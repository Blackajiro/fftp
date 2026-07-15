# Local OpenSSH fixture

This fixture is for the ignored libssh integration spike. It contains only a non-production test password.

```sh
pnpm test:integration
```

The runner builds the disposable container, starts it on port 2222, runs the ignored SSH test, and removes it. Rebuilding the container generates a new host key, allowing the changed-key blocking path to be tested. Never point this test at a real server.
