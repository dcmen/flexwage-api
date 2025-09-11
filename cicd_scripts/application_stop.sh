# sudo env PATH=$PATH:/usr/local/bin /usr/local/lib/node_modules/pm2/bin/pm2 unstartup systemd -u ec2-user --hp /home/ec2-user
set -x
cd /etc/profile.d/
. /etc/profile.d/env.sh

pm2 update  # if the server is manually restarted, this is necessary to sync with previous pm2 services to avoid subsequent errors

# # stop pm2 cashd-mobile-api service only if the application is already running
if [[ $(/usr/local/bin/pm2 status | grep cashd-mobile-api) ]] 
then
    /usr/local/bin/pm2 stop "cashd-mobile-api-${TYPE}-${PORT}"
    /usr/local/bin/pm2 delete "cashd-mobile-api-${TYPE}-${PORT}"
fi