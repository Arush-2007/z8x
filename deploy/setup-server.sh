#!/bin/bash
# Prepares a new server with Ubuntu 24.04. Run it once, as root:
#
#   bash setup-server.sh '<public key that GitHub deploys with>'
#
# Running it again changes nothing that is right already.
set -euo pipefail

deploy_key=${1:?Give the public key that GitHub deploys with}
[ "$(id -u)" = 0 ] || {
  echo "Run this as root" >&2
  exit 1
}
export DEBIAN_FRONTEND=noninteractive

apt-get update
apt-get install -y docker.io docker-compose-v2 ufw unattended-upgrades curl openssl zstd

# Programs go on running while Docker itself is updated.
cat >/etc/docker/daemon.json <<'JSON'
{ "live-restore": true, "log-driver": "local", "userland-proxy": false }
JSON
systemctl enable docker
systemctl restart docker

# Security updates come by themselves, and a restart that they need at 03:00 in India.
timedatectl set-timezone Etc/UTC
cat >/etc/apt/apt.conf.d/60z8x <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "21:30";
CONF

# For moments that need more memory than there is.
if [ ! -e /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  echo '/swapfile none swap sw 0 0' >>/etc/fstab
  swapon /swapfile
fi

ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443
ufw --force enable

# Whoever may use Docker can do everything on this server. So this key is as
# powerful as root, and lies only in GitHub.
id deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash deploy
usermod -aG docker deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
printf 'no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty %s\n' "$deploy_key" \
  >/home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys
install -d -m 750 -o deploy -g deploy /opt/z8x
# Each deploy brings a folder of its own. This one is for what comes before the
# first deploy: filling in the settings, and putting a backup back.
if [ ! -e /opt/z8x/current ]; then
  sudo -u deploy mkdir -p /opt/z8x/versions/setup
  curl -fsSL https://github.com/Arush-2007/z8x/archive/main.tar.gz |
    sudo -u deploy tar --extract --gzip --directory /opt/z8x/versions/setup \
      --strip-components 2 z8x-main/deploy
  sudo -u deploy ln -sfn versions/setup/manage.sh /opt/z8x/manage.sh
fi

# Nobody can guess a key. Without one for root, this would lock everybody out.
if [ -s /root/.ssh/authorized_keys ]; then
  echo 'PasswordAuthentication no' >/etc/ssh/sshd_config.d/10-z8x.conf
  systemctl reload ssh
elif grep -qi '^passwordauthentication yes' <<<"$(sshd -T)"; then
  echo "Passwords still work here, because root has no key yet" >&2
fi

echo "The server is ready"
