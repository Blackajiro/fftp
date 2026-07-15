FROM alpine:3.22.1@sha256:4bcff63911fcb4448bd4fdacec207030997caf25e9bea4045fa6c8c44de311d1

RUN apk add --no-cache openssh \
    && ssh-keygen -A \
    && adduser -D -s /bin/sh fftp \
    && printf 'fftp:fftp-test-password\n' | chpasswd \
    && mkdir -p '/home/fftp/a folder/deep' /home/fftp/.hidden \
    && touch '/home/fftp/a folder/é.txt' /home/fftp/.hidden/dotfile \
    && chown -R fftp:fftp /home/fftp

COPY sshd_config /etc/ssh/sshd_config

EXPOSE 22
CMD ["/usr/sbin/sshd", "-D", "-e"]

