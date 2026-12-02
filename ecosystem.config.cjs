module.exports = {
  apps: [
    {
      name: 'ruang-temu-backend',
      cwd: './backend',
      script: 'dist/server.js',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      kill_timeout: 5000,
      merge_logs: true,
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: 5000,
      },
    },
    {
      name: 'ruang-temu-frontend',
      cwd: './frontend',
      script: './node_modules/next/dist/bin/next',
      args: 'start -H 127.0.0.1 -p 3000',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '768M',
      kill_timeout: 5000,
      merge_logs: true,
      time: true,
      env: {
        NODE_ENV: 'production',
        BACKEND_INTERNAL_URL: 'http://127.0.0.1:5000',
      },
    },
  ],
};
