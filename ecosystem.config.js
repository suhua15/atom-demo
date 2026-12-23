module.exports = {
  apps: [
    {
      name: "atoms-demo",
      script: "node_modules/next/dist/bin/next",
      args: "start -p 3001",
      cwd: __dirname,
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "512M",
      time: true,
      env: { NODE_ENV: "production" },
    },
  ],
};
