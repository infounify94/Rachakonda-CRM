module.exports = {
  apps: [{
    name: "rs-crm",
    cwd: "/srv/rscrm/app",
    script: "node_modules/next/dist/bin/next",
    args: "start -H 127.0.0.1 -p 3215",
    instances: 1,
    exec_mode: "fork",
    autorestart: true,
    restart_delay: 5000,
    max_restarts: 8,
    kill_timeout: 15000,
    env: { NODE_ENV: "production", CRM_AUTH_MODE: "staff", NEXT_TELEMETRY_DISABLED: "1" },
  }],
};
