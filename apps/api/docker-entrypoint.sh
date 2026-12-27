#!/bin/sh
set -eu

# Migrations run on every start rather than as a step in deploy.sh. With nothing
# to do they cost about a second, and the alternative loses: a container that
# comes back after a crash would otherwise serve against whatever schema it
# happened to find. When they fail this script ends too, and Docker's restart
# tries them again.
echo "api: applying migrations"
node prisma/migrate.mts

# exec, so the server is PID 1 and receives SIGTERM from `docker stop` directly.
echo "api: starting"
exec node dist/src/main.js
