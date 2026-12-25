// Next standalone KHÔNG tự đọc .env file lúc runtime → nạp .env.production (gitignored,
// nằm trên server) rồi bơm vào env của app. Không có secret trong file commit này.
require("dotenv").config({ path: ".env.production" });

module.exports = {
  apps: [
    {
      name: "ogs-os",
      script: ".next/standalone/server.js",
      env: {
        NODE_ENV: "production",
        PORT: process.env.PORT || 3000,
        DATABASE_URL: process.env.DATABASE_URL,
        AUTH_SECRET: process.env.AUTH_SECRET,
        NEXTAUTH_URL: process.env.NEXTAUTH_URL,
        // BẮT BUỘC: action ID ổn định qua mỗi deploy → hết "Failed to find Server Action".
        NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY,
        REDIS_URL: process.env.REDIS_URL,
        R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
        R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
        R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
        R2_BUCKET_NAME: process.env.R2_BUCKET_NAME,
        R2_PUBLIC_URL: process.env.R2_PUBLIC_URL,
        // Thông báo đẩy app di động (FCM — EXC-1436). Thiếu cả 2 → bỏ qua gửi đẩy, chat vẫn chạy.
        FIREBASE_SERVICE_ACCOUNT_JSON: process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
        FIREBASE_SERVICE_ACCOUNT_FILE: process.env.FIREBASE_SERVICE_ACCOUNT_FILE,
        // Thông báo đẩy Web Push lên điện thoại (OGS-266). Thiếu 1 trong 3 → bỏ qua Web Push, thông báo trong app vẫn chạy.
        VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY,
        VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
        VAPID_SUBJECT: process.env.VAPID_SUBJECT,
      },
      instances: 1,
      exec_mode: "fork",
      watch: false,
      max_memory_restart: "500M",
      error_file: "./logs/error.log",
      out_file: "./logs/out.log",
      merge_logs: true,
      time: true,
    },
  ],
};
