use std::{
    collections::HashMap,
    fs::File,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, Condvar, Mutex},
    time::{Duration, SystemTime},
};

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use libssh_rs::{
    AuthMethods, AuthStatus, Channel, FileType, KnownHosts, OpenFlags, PublicKeyHashType, Session,
    Sftp, SshOption,
};
use secrecy::{ExposeSecret, SecretString};
use serde::{Deserialize, Serialize};
use tauri::Emitter;
use thiserror::Error;
use uuid::Uuid;
use zeroize::Zeroize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictItem {
    pub local_path: String,
    pub remote_path: String,
    pub file_name: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferStartPayload {
    pub connection_id: String,
    pub transfer_id: String,
    pub file_name: String,
    pub total_bytes: u64,
    pub kind: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferProgressPayload {
    pub connection_id: String,
    pub transfer_id: String,
    pub bytes_written: u64,
    pub speed: f64,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct TransferStatus {
    pub is_paused: bool,
    pub is_cancelled: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectInput {
    profile: ConnectionProfile,
    secret: Option<String>,
    answers: Vec<String>,
    remember_secret: bool,
    trust_unknown_host: bool,
    #[serde(default)]
    use_keychain: bool,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionProfile {
    id: String,
    name: String,
    host: String,
    port: u16,
    username: String,
    auth_method: AuthMethod,
    identity_file: Option<String>,
    #[serde(default)]
    from_ssh_config: bool,
    icon: Option<String>,
    color: Option<String>,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum AuthMethod {
    Automatic,
    Password,
    Key,
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum ConnectResult {
    Connected {
        #[serde(rename = "connectionId")]
        connection_id: String,
        #[serde(rename = "homeToken")]
        home_token: String,
    },
    HostVerificationRequired {
        host: String,
        fingerprint: String,
    },
    AuthenticationRequired {
        prompts: Vec<AuthPrompt>,
    },
}

#[derive(Serialize)]
pub struct AuthPrompt {
    prompt: String,
    echo: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryListing {
    token: String,
    display_path: String,
    parent_token: Option<String>,
    entries: Vec<RemoteEntry>,
}

#[derive(Serialize)]
pub struct RemoteEntry {
    token: String,
    name: String,
    kind: EntryKind,
    size: u64,
    modified: Option<u64>,
    permissions: Option<u32>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
enum EntryKind {
    File,
    Directory,
    Symlink,
    Other,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ConflictStrategy {
    Replace,
    KeepBoth,
    Skip,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DownloadConflictStrategy {
    Replace,
    KeepBoth,
}

#[derive(Error, Debug)]
pub enum AppError {
    #[error("SSH/SFTP operation failed: {0}")]
    Ssh(#[from] libssh_rs::Error),
    #[error("Terminal input/output failed: {0}")]
    Io(#[from] std::io::Error),
    #[error(
        "The server host key changed. Connection blocked to protect you from a possible attack."
    )]
    HostKeyChanged,
    #[error(
        "The server presented a different host key type. Connection blocked to protect you from a possible attack."
    )]
    HostKeyConflict,
    #[error("Authentication failed. Check your username, key, agent, or password.")]
    AuthenticationFailed,
    #[error("The remote path token is invalid")]
    InvalidPathToken,
    #[error("This terminal is not open")]
    TerminalNotOpen,
    #[error("Internal connection lock failed")]
    LockFailed,
    #[error("Use a single file or folder name without slashes")]
    InvalidName,
    #[error("The selected local path has no file name")]
    InvalidLocalPath,
    #[error("Apple Keychain could not save this credential")]
    Keychain,
    #[error("Could not delete {path}: {reason}")]
    DeleteFailed { path: String, reason: String },
    #[error("Permission mode must use only owner/group/other rwx bits")]
    InvalidPermissionMode,
    #[error("Remote chmod failed: {0}")]
    PermissionChangeFailed(String),
}

pub struct Workspace {
    files: Mutex<Sftp>,
    terminal: Mutex<TerminalConnection>,
    profile: ConnectionProfile,
    secret: Option<SecretString>,
    answers: Vec<SecretString>,
}

struct TerminalConnection {
    session: Session,
    channel: Option<Channel>,
}

pub struct TransferLimiter {
    active: Mutex<usize>,
    ready: Condvar,
}

impl Default for TransferLimiter {
    fn default() -> Self {
        Self {
            active: Mutex::new(0),
            ready: Condvar::new(),
        }
    }
}

struct TransferPermit<'a>(&'a TransferLimiter);

pub struct TransferContext<'a> {
    pub app: &'a tauri::AppHandle,
    pub connection_id: &'a str,
    pub statuses: &'a Arc<Mutex<HashMap<String, TransferStatus>>>,
    pub global_paused: &'a Arc<Mutex<bool>>,
    pub transfer_id: &'a str,
    pub limiter: &'a TransferLimiter,
}

enum AuthOutcome {
    Authenticated,
    Prompts(Vec<AuthPrompt>),
}

pub fn connect(
    input: ConnectInput,
) -> Result<(ConnectResult, Option<(String, Workspace)>), AppError> {
    let secret = match input.secret {
        Some(value) => Some(SecretString::from(value)),
        None => {
            if input.use_keychain {
                keyring::Entry::new("app.fftp.desktop", &input.profile.id)
                    .ok()
                    .and_then(|entry| entry.get_password().ok())
                    .map(SecretString::from)
            } else {
                None
            }
        }
    };
    let answers: Vec<SecretString> = input.answers.into_iter().map(SecretString::from).collect();

    let file_session = configured_session(&input.profile)?;
    file_session.connect()?;

    if let Some(result) = verify_host(&file_session, &input.profile.host, input.trust_unknown_host)?
    {
        return Ok((result, None));
    }

    match authenticate(
        &file_session,
        input.profile.auth_method,
        secret.as_ref(),
        &answers,
    )? {
        AuthOutcome::Prompts(prompts) => {
            return Ok((ConnectResult::AuthenticationRequired { prompts }, None));
        }
        AuthOutcome::Authenticated => {}
    }

    let sftp = file_session.sftp()?;
    let home = sftp.canonicalize(".")?;

    // A separate libssh session keeps terminal reads from serializing SFTP operations.
    let terminal_session = configured_session(&input.profile)?;
    terminal_session.connect()?;
    match verify_host(&terminal_session, &input.profile.host, false)? {
        None => {}
        Some(_) => return Err(AppError::HostKeyConflict),
    }
    match authenticate(
        &terminal_session,
        input.profile.auth_method,
        secret.as_ref(),
        &answers,
    )? {
        AuthOutcome::Authenticated => {}
        AuthOutcome::Prompts(_) => return Err(AppError::AuthenticationFailed),
    }

    if input.use_keychain
        && input.remember_secret
        && let Some(secret) = secret.as_ref()
    {
        let entry = keyring::Entry::new("app.fftp.desktop", &input.profile.id)
            .map_err(|_| AppError::Keychain)?;
        entry
            .set_password(secret.expose_secret())
            .map_err(|_| AppError::Keychain)?;
    }

    let connection_id = Uuid::new_v4().to_string();
    let home_token = encode_path(&home);
    let workspace = Workspace {
        files: Mutex::new(sftp),
        terminal: Mutex::new(TerminalConnection {
            session: terminal_session,
            channel: None,
        }),
        profile: input.profile,
        secret,
        answers,
    };

    Ok((
        ConnectResult::Connected {
            connection_id: connection_id.clone(),
            home_token,
        },
        Some((connection_id, workspace)),
    ))
}

fn configured_session(profile: &ConnectionProfile) -> Result<Session, AppError> {
    let session = Session::new()?;
    session.set_option(SshOption::Hostname(profile.host.clone()))?;
    // libssh owns OpenSSH config parsing and resolution. Missing config is not fatal.
    let _ = session.options_parse_config(None);
    if !profile.from_ssh_config && !profile.username.is_empty() {
        session.set_option(SshOption::User(Some(profile.username.clone())))?;
    }
    if !profile.from_ssh_config {
        session.set_option(SshOption::Port(profile.port))?;
    }
    session.set_option(SshOption::Timeout(Duration::from_secs(15)))?;
    if let Some(identity_file) = profile.identity_file.as_ref() {
        session.set_option(SshOption::AddIdentity(identity_file.clone()))?;
    }
    Ok(session)
}

pub fn import_ssh_config() -> Result<Vec<ConnectionProfile>, String> {
    use ssh2_config::{ParseRule, SshConfig};

    let rules = ParseRule::ALLOW_UNKNOWN_FIELDS | ParseRule::ALLOW_UNSUPPORTED_FIELDS;
    let config = SshConfig::parse_default_file(rules).map_err(|error| error.to_string())?;
    let mut profiles = Vec::new();
    for host in config.get_hosts() {
        for clause in &host.pattern {
            let alias = &clause.pattern;
            if clause.negated
                || alias == "*"
                || alias.contains('*')
                || alias.contains('?')
                || alias.contains('[')
            {
                continue;
            }
            let params = config.query(alias);
            profiles.push(ConnectionProfile {
                id: Uuid::new_v4().to_string(),
                name: alias.clone(),
                host: alias.clone(),
                port: params.port.unwrap_or(22),
                username: params.user.unwrap_or_default(),
                auth_method: AuthMethod::Automatic,
                identity_file: None,
                from_ssh_config: true,
                icon: None,
                color: None,
            });
        }
    }
    profiles.sort_by_key(|profile| profile.name.to_lowercase());
    profiles.dedup_by(|left, right| left.name == right.name);
    Ok(profiles)
}

fn verify_host(
    session: &Session,
    host: &str,
    trust_unknown: bool,
) -> Result<Option<ConnectResult>, AppError> {
    match session.is_known_server()? {
        KnownHosts::Ok => Ok(None),
        KnownHosts::Changed => Err(AppError::HostKeyChanged),
        KnownHosts::Other => Err(AppError::HostKeyConflict),
        KnownHosts::NotFound | KnownHosts::Unknown => {
            let fingerprint = session
                .get_server_public_key()?
                .get_public_key_hash_hexa(PublicKeyHashType::Sha256)?;
            if trust_unknown {
                session.update_known_hosts_file()?;
                Ok(None)
            } else {
                Ok(Some(ConnectResult::HostVerificationRequired {
                    host: host.to_owned(),
                    fingerprint: format!("SHA256 {fingerprint}"),
                }))
            }
        }
    }
}

fn authenticate(
    session: &Session,
    selected: AuthMethod,
    secret: Option<&SecretString>,
    answers: &[SecretString],
) -> Result<AuthOutcome, AppError> {
    if session.userauth_none(None)? == AuthStatus::Success {
        return Ok(AuthOutcome::Authenticated);
    }
    let methods = session.userauth_list(None)?;

    if !matches!(selected, AuthMethod::Password) && methods.contains(AuthMethods::PUBLIC_KEY) {
        let status =
            session.userauth_public_key_auto(None, secret.map(ExposeSecret::expose_secret))?;
        if status == AuthStatus::Success {
            return Ok(AuthOutcome::Authenticated);
        }
        if session.userauth_agent(None)? == AuthStatus::Success {
            return Ok(AuthOutcome::Authenticated);
        }
    }

    if methods.contains(AuthMethods::INTERACTIVE) {
        let mut status = session.userauth_keyboard_interactive(None, None)?;
        while status == AuthStatus::Info {
            let info = session.userauth_keyboard_interactive_info()?;
            let mut supplied: Vec<String> = if answers.len() >= info.prompts.len() {
                answers
                    .iter()
                    .take(info.prompts.len())
                    .map(|answer| answer.expose_secret().to_owned())
                    .collect()
            } else if info.prompts.len() == 1 && secret.is_some() {
                vec![secret.expect("checked above").expose_secret().to_owned()]
            } else {
                return Ok(AuthOutcome::Prompts(
                    info.prompts
                        .into_iter()
                        .map(|prompt| AuthPrompt {
                            prompt: prompt.prompt,
                            echo: prompt.echo,
                        })
                        .collect(),
                ));
            };
            session.userauth_keyboard_interactive_set_answers(&supplied)?;
            supplied.zeroize();
            status = session.userauth_keyboard_interactive(None, None)?;
        }
        if status == AuthStatus::Success {
            return Ok(AuthOutcome::Authenticated);
        }
    }

    if methods.contains(AuthMethods::PASSWORD)
        && let Some(secret) = secret
        && session.userauth_password(None, Some(secret.expose_secret()))? == AuthStatus::Success
    {
        return Ok(AuthOutcome::Authenticated);
    }

    Err(AppError::AuthenticationFailed)
}

impl Workspace {
    pub fn list_directory_path(&self, path: &str) -> Result<DirectoryListing, AppError> {
        self.list_directory(&encode_path(path))
    }

    pub fn list_directory(&self, token: &str) -> Result<DirectoryListing, AppError> {
        let requested = decode_path(token)?;
        let sftp = self.files.lock().map_err(|_| AppError::LockFailed)?;
        let canonical = sftp.canonicalize(&requested)?;
        let mut entries = Vec::new();
        for metadata in sftp.read_dir(&canonical)? {
            let Some(name) = metadata.name() else {
                // libssh-rs exposes names as UTF-8 strings. We refuse lossy addressing.
                continue;
            };
            if name == "." || name == ".." {
                continue;
            }
            let child_path = join_remote_path(&canonical, name);
            let kind = match metadata.file_type() {
                Some(FileType::Regular) => EntryKind::File,
                Some(FileType::Directory) => EntryKind::Directory,
                Some(FileType::Symlink) => EntryKind::Symlink,
                _ => EntryKind::Other,
            };
            entries.push(RemoteEntry {
                token: encode_path(&child_path),
                name: name.to_owned(),
                kind,
                size: metadata.len().unwrap_or(0),
                modified: metadata.modified().and_then(system_time_seconds),
                permissions: metadata.permissions(),
            });
        }
        entries.sort_by_key(|entry| entry.name.to_lowercase());
        let parent_token = parent_remote_path(&canonical).map(encode_path);
        Ok(DirectoryListing {
            token: encode_path(&canonical),
            display_path: canonical,
            parent_token,
            entries,
        })
    }

    pub fn terminal_open(&self, columns: u32, rows: u32) -> Result<(), AppError> {
        let mut terminal = self.terminal.lock().map_err(|_| AppError::LockFailed)?;
        if terminal.channel.is_some() {
            return Ok(());
        }
        let channel = terminal.session.new_channel()?;
        channel.open_session()?;
        channel.request_pty("xterm-256color", columns, rows)?;
        channel.request_shell()?;
        terminal.channel = Some(channel);
        Ok(())
    }

    pub fn terminal_read(&self) -> Result<Vec<u8>, AppError> {
        let terminal = self.terminal.lock().map_err(|_| AppError::LockFailed)?;
        let channel = terminal.channel.as_ref().ok_or(AppError::TerminalNotOpen)?;
        let mut buffer = vec![0; 64 * 1024];
        let read = channel.read_nonblocking(&mut buffer, false)?;
        buffer.truncate(read);
        Ok(buffer)
    }

    pub fn terminal_write(&self, data: &[u8]) -> Result<(), AppError> {
        let terminal = self.terminal.lock().map_err(|_| AppError::LockFailed)?;
        let channel = terminal.channel.as_ref().ok_or(AppError::TerminalNotOpen)?;
        channel.stdin().write_all(data)?;
        Ok(())
    }

    pub fn terminal_resize(&self, columns: u32, rows: u32) -> Result<(), AppError> {
        let terminal = self.terminal.lock().map_err(|_| AppError::LockFailed)?;
        terminal
            .channel
            .as_ref()
            .ok_or(AppError::TerminalNotOpen)?
            .change_pty_size(columns, rows)?;
        Ok(())
    }

    pub fn terminal_open_directory(&self, token: &str) -> Result<(), AppError> {
        use std::borrow::Cow;

        let path = decode_path(token)?;
        let escaped = shell_escape::unix::escape(Cow::Borrowed(path.as_str()));
        self.terminal_write(format!("cd -- {escaped}\n").as_bytes())
    }

    pub fn create_directory(&self, parent_token: &str, name: &str) -> Result<(), AppError> {
        validate_name(name)?;
        let parent = decode_path(parent_token)?;
        let path = join_remote_path(&parent, name);
        self.files
            .lock()
            .map_err(|_| AppError::LockFailed)?
            .create_dir(&path, 0o755)?;
        Ok(())
    }

    pub fn create_file(&self, parent_token: &str, name: &str) -> Result<(), AppError> {
        validate_name(name)?;
        let parent = decode_path(parent_token)?;
        let path = join_remote_path(&parent, name);
        let sftp = self.files.lock().map_err(|_| AppError::LockFailed)?;
        sftp.open(
            &path,
            OpenFlags::WRITE_ONLY | OpenFlags::CREATE | OpenFlags::TRUNCATE,
            0o644,
        )?;
        Ok(())
    }

    pub fn rename_entry(&self, token: &str, new_name: &str) -> Result<(), AppError> {
        validate_name(new_name)?;
        let old_path = decode_path(token)?;
        let parent = parent_remote_path(&old_path).ok_or(AppError::InvalidName)?;
        let new_path = join_remote_path(parent, new_name);
        self.files
            .lock()
            .map_err(|_| AppError::LockFailed)?
            .rename(&old_path, &new_path)?;
        Ok(())
    }

    pub fn move_entry(
        &self,
        token: &str,
        destination_directory_token: &str,
    ) -> Result<(), AppError> {
        let old_path = decode_path(token)?;
        let dest_dir = decode_path(destination_directory_token)?;
        let name = std::path::Path::new(&old_path)
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or(AppError::InvalidName)?;
        let new_path = join_remote_path(&dest_dir, name);
        self.files
            .lock()
            .map_err(|_| AppError::LockFailed)?
            .rename(&old_path, &new_path)?;
        Ok(())
    }

    pub fn copy_entry(
        &self,
        token: &str,
        destination_directory_token: &str,
    ) -> Result<(), AppError> {
        let old_path = decode_path(token)?;
        let dest_dir = decode_path(destination_directory_token)?;
        let name = std::path::Path::new(&old_path)
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or(AppError::InvalidName)?;
        let new_path = join_remote_path(&dest_dir, name);

        let sftp = self.files.lock().map_err(|_| AppError::LockFailed)?;
        self.copy_entry_recursive(&sftp, &old_path, &new_path)
    }

    fn copy_entry_recursive(
        &self,
        sftp: &Sftp,
        source_path: &str,
        destination_path: &str,
    ) -> Result<(), AppError> {
        if sftp.metadata(destination_path).is_ok() {
            return Err(AppError::Io(std::io::Error::new(
                std::io::ErrorKind::AlreadyExists,
                "A destination item with the same name already exists",
            )));
        }
        let metadata = sftp.metadata(source_path)?;
        if metadata.file_type() == Some(FileType::Directory) {
            sftp.create_dir(destination_path, 0o755)?;
            for entry in sftp.read_dir(source_path)? {
                let Some(name) = entry.name() else { continue };
                if name == "." || name == ".." {
                    continue;
                }
                self.copy_entry_recursive(
                    sftp,
                    &join_remote_path(source_path, name),
                    &join_remote_path(destination_path, name),
                )?;
            }
            return Ok(());
        }
        let mut source = sftp.open(source_path, OpenFlags::READ_ONLY, 0)?;
        let mut dest = sftp.open(
            destination_path,
            OpenFlags::WRITE_ONLY | OpenFlags::CREATE,
            0o644,
        )?;
        std::io::copy(&mut source, &mut dest)?;
        dest.flush()?;
        Ok(())
    }

    pub fn delete_entry(&self, token: &str, _is_directory: bool) -> Result<(), AppError> {
        let path = decode_path(token)?;
        let sftp = self.files.lock().map_err(|_| AppError::LockFailed)?;
        self.delete_recursive(&sftp, &path)
    }

    fn delete_recursive(&self, sftp: &Sftp, path: &str) -> Result<(), AppError> {
        let metadata = sftp
            .metadata(path)
            .map_err(|error| AppError::DeleteFailed {
                path: path.to_owned(),
                reason: error.to_string(),
            })?;
        if metadata.file_type() == Some(FileType::Directory) {
            for entry in sftp
                .read_dir(path)
                .map_err(|error| AppError::DeleteFailed {
                    path: path.to_owned(),
                    reason: error.to_string(),
                })?
            {
                let Some(name) = entry.name() else { continue };
                if name == "." || name == ".." {
                    continue;
                }
                self.delete_recursive(sftp, &join_remote_path(path, name))?;
            }
            sftp.remove_dir(path)
                .map_err(|error| AppError::DeleteFailed {
                    path: path.to_owned(),
                    reason: error.to_string(),
                })?;
        } else {
            sftp.remove_file(path)
                .map_err(|error| AppError::DeleteFailed {
                    path: path.to_owned(),
                    reason: error.to_string(),
                })?;
        }
        Ok(())
    }

    fn upload_recursive(
        &self,
        context: &TransferContext<'_>,
        sftp: &Sftp,
        source: &Path,
        destination_dir: &str,
        conflict_strategy: ConflictStrategy,
    ) -> Result<(), AppError> {
        let file_name = source
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or(AppError::InvalidLocalPath)?;

        let requested_path = join_remote_path(destination_dir, file_name);

        if source.is_dir() {
            if sftp.metadata(&requested_path).is_err() {
                sftp.create_dir(&requested_path, 0o755)?;
            }
            for entry in std::fs::read_dir(source)? {
                let entry = entry?;
                self.upload_recursive(
                    context,
                    sftp,
                    &entry.path(),
                    &requested_path,
                    conflict_strategy,
                )?;
            }
        } else {
            let file_size = source.metadata()?.len();

            // Emit start event
            let _ = context.app.emit(
                "transfer-start",
                TransferStartPayload {
                    connection_id: context.connection_id.to_owned(),
                    transfer_id: context.transfer_id.to_owned(),
                    file_name: file_name.to_string(),
                    total_bytes: file_size,
                    kind: "upload".to_string(),
                },
            );

            let temporary_path =
                join_remote_path(destination_dir, &format!(".fftp-{}.part", Uuid::new_v4()));
            let mut source_file = File::open(source)?;
            let mut remote = sftp.open(
                &temporary_path,
                OpenFlags::WRITE_ONLY | OpenFlags::CREATE | OpenFlags::TRUNCATE,
                0o600,
            )?;

            let mut buffer = [0u8; 16384]; // 16KB buffer
            let mut bytes_written = 0u64;
            let start_time = std::time::Instant::now();
            let mut last_emit = std::time::Instant::now();

            loop {
                // Pause and cancel check
                loop {
                    let is_paused = {
                        let global = context
                            .global_paused
                            .lock()
                            .map(|guard| *guard)
                            .unwrap_or(false);
                        let specific = context
                            .statuses
                            .lock()
                            .ok()
                            .and_then(|t| t.get(context.transfer_id).map(|s| s.is_paused))
                            .unwrap_or(false);
                        global || specific
                    };

                    let is_cancelled = {
                        context
                            .statuses
                            .lock()
                            .ok()
                            .and_then(|t| t.get(context.transfer_id).map(|s| s.is_cancelled))
                            .unwrap_or(false)
                    };

                    if is_cancelled {
                        let _ = sftp.remove_file(&temporary_path);
                        return Err(AppError::Io(std::io::Error::new(
                            std::io::ErrorKind::Interrupted,
                            "Transfer cancelled by user",
                        )));
                    }

                    if !is_paused {
                        break;
                    }

                    std::thread::sleep(std::time::Duration::from_millis(100));
                }

                let n = source_file.read(&mut buffer)?;
                if n == 0 {
                    break;
                }
                remote.write_all(&buffer[..n])?;
                bytes_written += n as u64;

                if last_emit.elapsed() >= std::time::Duration::from_millis(100) {
                    let elapsed = start_time.elapsed().as_secs_f64();
                    let speed = if elapsed > 0.0 {
                        bytes_written as f64 / elapsed
                    } else {
                        0.0
                    };
                    let _ = context.app.emit(
                        "transfer-progress",
                        TransferProgressPayload {
                            connection_id: context.connection_id.to_owned(),
                            transfer_id: context.transfer_id.to_owned(),
                            bytes_written,
                            speed,
                        },
                    );
                    last_emit = std::time::Instant::now();
                }
            }

            // Emit final progress for 100% completion
            let elapsed = start_time.elapsed().as_secs_f64();
            let speed = if elapsed > 0.0 {
                bytes_written as f64 / elapsed
            } else {
                0.0
            };
            let _ = context.app.emit(
                "transfer-progress",
                TransferProgressPayload {
                    connection_id: context.connection_id.to_owned(),
                    transfer_id: context.transfer_id.to_owned(),
                    bytes_written: file_size,
                    speed,
                },
            );

            remote.flush()?;
            drop(remote);

            let replaces_existing = sftp.metadata(&requested_path).is_ok()
                && matches!(conflict_strategy, ConflictStrategy::Replace);
            let final_path = if sftp.metadata(&requested_path).is_ok() {
                match conflict_strategy {
                    ConflictStrategy::Skip => {
                        let _ = sftp.remove_file(&temporary_path);
                        return Ok(());
                    }
                    ConflictStrategy::Replace => requested_path.clone(),
                    ConflictStrategy::KeepBoth => {
                        available_remote_name(sftp, destination_dir, file_name)
                    }
                }
            } else {
                requested_path.clone()
            };

            let backup_path = if replaces_existing {
                let backup =
                    join_remote_path(destination_dir, &format!(".fftp-{}.backup", Uuid::new_v4()));
                sftp.rename(&final_path, &backup)?;
                Some(backup)
            } else {
                None
            };
            if let Err(error) = sftp.rename(&temporary_path, &final_path) {
                if let Some(backup) = backup_path.as_deref() {
                    let _ = sftp.rename(backup, &final_path);
                }
                let _ = sftp.remove_file(&temporary_path);
                return Err(error.into());
            }
            if let Some(backup) = backup_path {
                let _ = sftp.remove_file(&backup);
            }
        }
        Ok(())
    }

    pub fn upload(
        &self,
        context: &TransferContext<'_>,
        local_path: &str,
        destination_token: &str,
        conflict_strategy: ConflictStrategy,
    ) -> Result<(), AppError> {
        let _permit = context.limiter.acquire()?;
        let source_path = Path::new(local_path);
        let destination = decode_path(destination_token)?;
        let sftp = self.transfer_sftp()?;
        self.upload_recursive(context, &sftp, source_path, &destination, conflict_strategy)
    }

    fn check_conflicts_recursive(
        &self,
        sftp: &Sftp,
        source: &Path,
        destination_dir: &str,
        conflicts: &mut Vec<ConflictItem>,
    ) -> Result<(), AppError> {
        let file_name = source
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or(AppError::InvalidLocalPath)?;

        let requested_path = join_remote_path(destination_dir, file_name);

        if source.is_dir() {
            for entry in std::fs::read_dir(source)? {
                let entry = entry?;
                self.check_conflicts_recursive(sftp, &entry.path(), &requested_path, conflicts)?;
            }
        } else {
            if sftp.metadata(&requested_path).is_ok() {
                conflicts.push(ConflictItem {
                    local_path: source.to_string_lossy().into_owned(),
                    remote_path: requested_path,
                    file_name: file_name.to_string(),
                });
            }
        }
        Ok(())
    }

    pub fn check_conflicts(
        &self,
        local_paths: &[String],
        destination_token: &str,
    ) -> Result<Vec<ConflictItem>, AppError> {
        let destination = decode_path(destination_token)?;
        let sftp = self.transfer_sftp()?;
        let mut conflicts = Vec::new();

        for path_str in local_paths {
            let path = Path::new(path_str);
            if path.exists() {
                self.check_conflicts_recursive(&sftp, path, &destination, &mut conflicts)?;
            }
        }

        Ok(conflicts)
    }

    fn download_recursive(
        &self,
        context: &TransferContext<'_>,
        sftp: &Sftp,
        remote_path: &str,
        local_path: &Path,
    ) -> Result<(), AppError> {
        let metadata = sftp.metadata(remote_path)?;

        if metadata.file_type() == Some(FileType::Directory) {
            if local_path.is_file() {
                return Err(AppError::InvalidLocalPath);
            }
            std::fs::create_dir_all(local_path)?;
            for entry_metadata in sftp.read_dir(remote_path)? {
                let Some(file_name) = entry_metadata.name() else {
                    continue;
                };
                if file_name == "." || file_name == ".." {
                    continue;
                }
                let next_remote = join_remote_path(remote_path, file_name);
                let next_local = local_path.join(file_name);
                self.download_recursive(context, sftp, &next_remote, &next_local)?;
            }
        } else {
            let total_size = metadata.len().unwrap_or(0);
            let file_name = local_path
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("file");

            // Emit start event
            let _ = context.app.emit(
                "transfer-start",
                TransferStartPayload {
                    connection_id: context.connection_id.to_owned(),
                    transfer_id: context.transfer_id.to_owned(),
                    file_name: file_name.to_string(),
                    total_bytes: total_size,
                    kind: "download".to_string(),
                },
            );

            let mut remote = sftp.open(remote_path, OpenFlags::READ_ONLY, 0)?;
            let parent = local_path.parent().ok_or(AppError::InvalidLocalPath)?;
            if parent.is_file() {
                return Err(AppError::InvalidLocalPath);
            }
            std::fs::create_dir_all(parent)?;
            if local_path.is_dir() {
                return Err(AppError::InvalidLocalPath);
            }
            let mut temporary = tempfile::NamedTempFile::new_in(parent)?;

            let mut buffer = [0u8; 16384]; // 16KB buffer
            let mut bytes_written = 0u64;
            let start_time = std::time::Instant::now();
            let mut last_emit = std::time::Instant::now();

            loop {
                // Pause and cancel check
                loop {
                    let is_paused = {
                        let global = context
                            .global_paused
                            .lock()
                            .map(|guard| *guard)
                            .unwrap_or(false);
                        let specific = context
                            .statuses
                            .lock()
                            .ok()
                            .and_then(|t| t.get(context.transfer_id).map(|s| s.is_paused))
                            .unwrap_or(false);
                        global || specific
                    };

                    let is_cancelled = {
                        context
                            .statuses
                            .lock()
                            .ok()
                            .and_then(|t| t.get(context.transfer_id).map(|s| s.is_cancelled))
                            .unwrap_or(false)
                    };

                    if is_cancelled {
                        return Err(AppError::Io(std::io::Error::new(
                            std::io::ErrorKind::Interrupted,
                            "Transfer cancelled by user",
                        )));
                    }

                    if !is_paused {
                        break;
                    }

                    std::thread::sleep(std::time::Duration::from_millis(100));
                }

                let n = remote.read(&mut buffer)?;
                if n == 0 {
                    break;
                }
                temporary.write_all(&buffer[..n])?;
                bytes_written += n as u64;

                if last_emit.elapsed() >= std::time::Duration::from_millis(100) {
                    let elapsed = start_time.elapsed().as_secs_f64();
                    let speed = if elapsed > 0.0 {
                        bytes_written as f64 / elapsed
                    } else {
                        0.0
                    };
                    let _ = context.app.emit(
                        "transfer-progress",
                        TransferProgressPayload {
                            connection_id: context.connection_id.to_owned(),
                            transfer_id: context.transfer_id.to_owned(),
                            bytes_written,
                            speed,
                        },
                    );
                    last_emit = std::time::Instant::now();
                }
            }

            let elapsed = start_time.elapsed().as_secs_f64();
            let speed = if elapsed > 0.0 {
                bytes_written as f64 / elapsed
            } else {
                0.0
            };
            let _ = context.app.emit(
                "transfer-progress",
                TransferProgressPayload {
                    connection_id: context.connection_id.to_owned(),
                    transfer_id: context.transfer_id.to_owned(),
                    bytes_written: total_size,
                    speed,
                },
            );

            temporary.flush()?;
            let backup = if local_path.exists() {
                let backup = parent.join(format!(".fftp-{}.backup", Uuid::new_v4()));
                std::fs::rename(local_path, &backup)?;
                Some(backup)
            } else {
                None
            };
            if let Err(error) = temporary.persist(local_path) {
                if let Some(backup) = backup.as_deref() {
                    let _ = std::fs::rename(backup, local_path);
                }
                return Err(AppError::Io(error.error));
            }
            if let Some(backup) = backup {
                let _ = std::fs::remove_file(backup);
            }
        }
        Ok(())
    }

    pub fn download(
        &self,
        context: &TransferContext<'_>,
        remote_token: &str,
        local_path: &str,
        conflict_strategy: DownloadConflictStrategy,
    ) -> Result<String, AppError> {
        let _permit = context.limiter.acquire()?;
        let remote_path = decode_path(remote_token)?;
        let requested_destination = Path::new(local_path);
        let destination = match conflict_strategy {
            DownloadConflictStrategy::Replace => requested_destination.to_path_buf(),
            DownloadConflictStrategy::KeepBoth => available_local_path(requested_destination)?,
        };
        let sftp = self.transfer_sftp()?;
        self.download_recursive(context, &sftp, &remote_path, &destination)?;
        Ok(destination.to_string_lossy().into_owned())
    }

    pub fn set_permissions(&self, token: &str, mode: u32) -> Result<(), AppError> {
        let command = chmod_command(&decode_path(token)?, mode)?;
        let session = configured_session(&self.profile)?;
        session.connect()?;
        if verify_host(&session, &self.profile.host, false)?.is_some() {
            return Err(AppError::HostKeyConflict);
        }
        if !matches!(
            authenticate(
                &session,
                self.profile.auth_method,
                self.secret.as_ref(),
                &self.answers,
            )?,
            AuthOutcome::Authenticated
        ) {
            return Err(AppError::AuthenticationFailed);
        }

        let channel = session.new_channel()?;
        channel.open_session()?;
        channel.request_exec(&command)?;
        let mut output = String::new();
        channel.stdout().read_to_string(&mut output)?;
        let mut error_output = String::new();
        channel.stderr().read_to_string(&mut error_output)?;
        if output.contains("__fftp_chmod_status:0") {
            Ok(())
        } else {
            Err(AppError::PermissionChangeFailed(
                error_output
                    .lines()
                    .next()
                    .or_else(|| {
                        output
                            .lines()
                            .find(|line| !line.starts_with("__fftp_chmod_status:"))
                    })
                    .unwrap_or("server rejected chmod")
                    .to_owned(),
            ))
        }
    }

    fn transfer_sftp(&self) -> Result<Sftp, AppError> {
        let session = configured_session(&self.profile)?;
        session.connect()?;
        if verify_host(&session, &self.profile.host, false)?.is_some() {
            return Err(AppError::HostKeyConflict);
        }
        match authenticate(
            &session,
            self.profile.auth_method,
            self.secret.as_ref(),
            &self.answers,
        )? {
            AuthOutcome::Authenticated => session.sftp().map_err(AppError::from),
            AuthOutcome::Prompts(_) => Err(AppError::AuthenticationFailed),
        }
    }
}

impl TransferLimiter {
    fn acquire(&self) -> Result<TransferPermit<'_>, AppError> {
        let mut active = self.active.lock().map_err(|_| AppError::LockFailed)?;
        while *active >= 3 {
            active = self.ready.wait(active).map_err(|_| AppError::LockFailed)?;
        }
        *active += 1;
        Ok(TransferPermit(self))
    }
}

impl Drop for TransferPermit<'_> {
    fn drop(&mut self) {
        if let Ok(mut active) = self.0.active.lock() {
            *active = active.saturating_sub(1);
            self.0.ready.notify_one();
        }
    }
}

fn encode_path(path: &str) -> String {
    URL_SAFE_NO_PAD.encode(path.as_bytes())
}

fn decode_path(token: &str) -> Result<String, AppError> {
    let bytes = URL_SAFE_NO_PAD
        .decode(token)
        .map_err(|_| AppError::InvalidPathToken)?;
    String::from_utf8(bytes).map_err(|_| AppError::InvalidPathToken)
}

fn join_remote_path(directory: &str, name: &str) -> String {
    if directory == "/" {
        format!("/{name}")
    } else {
        format!("{}/{name}", directory.trim_end_matches('/'))
    }
}

fn validate_name(name: &str) -> Result<(), AppError> {
    if name.is_empty() || name == "." || name == ".." || name.contains('/') || name.contains('\0') {
        Err(AppError::InvalidName)
    } else {
        Ok(())
    }
}

fn available_remote_name(sftp: &Sftp, directory: &str, file_name: &str) -> String {
    let (stem, extension) = match file_name.rsplit_once('.') {
        Some((stem, extension)) if !stem.is_empty() => (stem, format!(".{extension}")),
        _ => (file_name, String::new()),
    };
    for number in 2.. {
        let candidate = join_remote_path(directory, &format!("{stem} ({number}){extension}"));
        if sftp.metadata(&candidate).is_err() {
            return candidate;
        }
    }
    unreachable!("an unbounded numeric suffix always has another candidate")
}

fn available_local_path(path: &Path) -> Result<PathBuf, AppError> {
    if !path.exists() {
        return Ok(path.to_path_buf());
    }
    let parent = path.parent().ok_or(AppError::InvalidLocalPath)?;
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or(AppError::InvalidLocalPath)?;
    let (stem, extension) = match file_name.rsplit_once('.') {
        Some((stem, extension)) if !stem.is_empty() => (stem, format!(".{extension}")),
        _ => (file_name, String::new()),
    };
    for number in 2.. {
        let candidate = parent.join(format!("{stem} ({number}){extension}"));
        if !candidate.exists() {
            return Ok(candidate);
        }
    }
    unreachable!("an unbounded numeric suffix always has another candidate")
}

fn chmod_command(path: &str, mode: u32) -> Result<String, AppError> {
    if mode > 0o777 {
        return Err(AppError::InvalidPermissionMode);
    }
    use std::borrow::Cow;
    let escaped = shell_escape::unix::escape(Cow::Borrowed(path));
    Ok(format!(
        "chmod {mode:03o} -- {escaped}; printf '\\n__fftp_chmod_status:%s\\n' $?"
    ))
}

fn parent_remote_path(path: &str) -> Option<&str> {
    if path == "/" {
        return None;
    }
    match path.rsplit_once('/') {
        Some(("", _)) => Some("/"),
        Some((parent, _)) => Some(parent),
        None => None,
    }
}

fn system_time_seconds(time: SystemTime) -> Option<u64> {
    time.duration_since(SystemTime::UNIX_EPOCH)
        .ok()
        .map(|value| value.as_secs())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn path_tokens_round_trip_without_frontend_path_logic() {
        let path = "/srv/a folder/é.txt";
        assert_eq!(decode_path(&encode_path(path)).unwrap(), path);
    }

    #[test]
    fn remote_parent_handles_root() {
        assert_eq!(parent_remote_path("/"), None);
        assert_eq!(parent_remote_path("/home"), Some("/"));
        assert_eq!(parent_remote_path("/home/me"), Some("/home"));
    }

    #[test]
    fn serialized_profiles_cannot_contain_credentials() {
        let profile = ConnectionProfile {
            id: "profile".to_owned(),
            name: "Example".to_owned(),
            host: "example.com".to_owned(),
            port: 22,
            username: "user".to_owned(),
            auth_method: AuthMethod::Automatic,
            identity_file: None,
            from_ssh_config: false,
            icon: None,
            color: None,
        };
        let json = serde_json::to_string(&profile).unwrap();
        assert!(!json.contains("password"));
        assert!(!json.contains("passphrase"));
        assert!(!json.contains("secret"));
        assert!(!json.contains("answer"));
    }

    #[test]
    fn chmod_accepts_only_nine_rwx_bits_and_quotes_the_path() {
        let command = chmod_command("/srv/a file;$(nope)", 0o754).unwrap();
        assert!(command.starts_with("chmod 754 -- "));
        assert!(command.contains("'"));
        assert!(matches!(
            chmod_command("/srv/file", 0o1000),
            Err(AppError::InvalidPermissionMode)
        ));
    }

    #[test]
    fn keep_both_chooses_a_free_local_name() {
        let directory = tempfile::tempdir().unwrap();
        let original = directory.path().join("report.txt");
        std::fs::write(&original, "already here").unwrap();
        std::fs::write(directory.path().join("report (2).txt"), "also here").unwrap();
        assert_eq!(
            available_local_path(&original).unwrap(),
            directory.path().join("report (3).txt")
        );
    }

    #[test]
    #[ignore = "requires the local tests/openssh container"]
    fn libssh_spike_authenticates_lists_and_opens_pty() {
        use std::io::Read as _;

        assert_eq!(std::env::var("FFTP_OPENSSH_TEST").as_deref(), Ok("1"));
        let known_hosts = tempfile::NamedTempFile::new().unwrap();
        let known_hosts_path = known_hosts.path().to_string_lossy().into_owned();

        let connect = || {
            let session = Session::new().unwrap();
            session
                .set_option(SshOption::Hostname("127.0.0.1".to_owned()))
                .unwrap();
            session.set_option(SshOption::Port(2222)).unwrap();
            session
                .set_option(SshOption::User(Some("fftp".to_owned())))
                .unwrap();
            session
                .set_option(SshOption::KnownHosts(Some(known_hosts_path.clone())))
                .unwrap();
            session.connect().unwrap();
            session
        };

        let session = connect();
        assert!(matches!(
            session.is_known_server().unwrap(),
            KnownHosts::Unknown | KnownHosts::NotFound
        ));
        session.update_known_hosts_file().unwrap();
        assert_eq!(session.is_known_server().unwrap(), KnownHosts::Ok);
        assert_eq!(
            session
                .userauth_password(None, Some("fftp-test-password"))
                .unwrap(),
            AuthStatus::Success
        );
        let sftp = session.sftp().unwrap();
        assert!(
            sftp.read_dir(".")
                .unwrap()
                .iter()
                .any(|entry| entry.name() == Some("a folder"))
        );

        let terminal_session = connect();
        assert_eq!(terminal_session.is_known_server().unwrap(), KnownHosts::Ok);
        assert_eq!(
            terminal_session
                .userauth_password(None, Some("fftp-test-password"))
                .unwrap(),
            AuthStatus::Success
        );
        let channel = terminal_session.new_channel().unwrap();
        channel.open_session().unwrap();
        channel.request_pty("xterm-256color", 80, 24).unwrap();
        channel.request_exec("printf fftp-spike").unwrap();
        let mut output = String::new();
        channel.stdout().read_to_string(&mut output).unwrap();
        assert_eq!(output, "fftp-spike");

        let chmod_session = connect();
        assert_eq!(chmod_session.is_known_server().unwrap(), KnownHosts::Ok);
        assert_eq!(
            chmod_session
                .userauth_password(None, Some("fftp-test-password"))
                .unwrap(),
            AuthStatus::Success
        );
        let chmod = chmod_session.new_channel().unwrap();
        chmod.open_session().unwrap();
        chmod
            .request_exec("chmod 640 -- '/home/fftp/a folder/é.txt'; stat -c %a -- '/home/fftp/a folder/é.txt'")
            .unwrap();
        let mut mode = String::new();
        chmod.stdout().read_to_string(&mut mode).unwrap();
        assert_eq!(mode.trim(), "640");
    }
}
