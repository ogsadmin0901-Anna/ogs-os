import "server-only";
import { S3Client } from "@aws-sdk/client-s3";

// Client R2 riêng để KÝ URL (presigned PUT / GET): SDK mới mặc định thêm checksum CRC32 (của body rỗng) vào presigned PUT → R2 từ
// chối upload. Cùng bucket + khoá với lib/r2 (biến môi trường R2_*), không thêm bí mật nào. Dùng chung cho tệp chat
// (lib/chat-attachments-server) và video bằng chứng của bot (lib/agent/video-upload).
export const r2Presigner = new S3Client({
  region: "auto",
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID!, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY! },
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
});
