import { test } from "node:test";
import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { FCM_SCOPE, GOOGLE_TOKEN_URL, buildFcmMessage, buildJwtAssertion, classifyFcmError, fcmSendUrl, parseServiceAccount } from "./fcm-model";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const accountJson = JSON.stringify({ project_id: "arena-os", client_email: "push@arena-os.iam.gserviceaccount.com", private_key: pem.replace(/\n/g, "\\n") });

test("đọc khoá service account (kể cả \\n dạng chữ); thiếu trường / sai JSON → null", () => {
  const account = parseServiceAccount(accountJson);
  assert.equal(account?.projectId, "arena-os");
  assert.ok(account?.privateKey.includes("\n"));
  assert.equal(parseServiceAccount(""), null);
  assert.equal(parseServiceAccount(undefined), null);
  assert.equal(parseServiceAccount("{không phải json"), null);
  assert.equal(parseServiceAccount(JSON.stringify({ project_id: "x", client_email: "y" })), null);
});

test("JWT xin access token: đúng claim, chữ ký RS256 kiểm được", () => {
  const account = parseServiceAccount(accountJson)!;
  const jwt = buildJwtAssertion(account, 1_800_000_000);
  const [header, claims, signature] = jwt.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(header, "base64url").toString()), { alg: "RS256", typ: "JWT" });
  const c = JSON.parse(Buffer.from(claims, "base64url").toString());
  assert.equal(c.iss, account.clientEmail);
  assert.equal(c.scope, FCM_SCOPE);
  assert.equal(c.aud, GOOGLE_TOKEN_URL);
  assert.equal(c.exp - c.iat, 3600);
  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${header}.${claims}`);
  assert.ok(verifier.verify(publicKey, Buffer.from(signature, "base64url")));
});

test("tin gửi 1 máy: có notification + data (chuỗi) + tag Android", () => {
  const body = buildFcmMessage("tok", { title: "Lan", body: "Chào", tag: "chat:c1", data: { conversationId: "c1" } });
  assert.equal(body.message.token, "tok");
  assert.deepEqual(body.message.notification, { title: "Lan", body: "Chào" });
  assert.equal(body.message.data.conversationId, "c1");
  assert.equal(body.message.android.notification.tag, "chat:c1");
  assert.equal(fcmSendUrl("arena-os"), "https://fcm.googleapis.com/v1/projects/arena-os/messages:send");
});

test("tin gửi iPhone (APNs) có âm báo mặc định của máy", () => {
  const body = buildFcmMessage("tok", { title: "Lan", body: "Chào", tag: "chat:c1", data: { conversationId: "c1" } });
  assert.equal(body.message.apns.payload.aps.sound, "default");
});

test("phân loại lỗi FCM: mã hỏng → xoá máy; quá tải → thử lại; còn lại → lỗi", () => {
  const err = (status: string, errorCode?: string, message = "") => ({
    error: { status, message, details: errorCode ? [{ "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError", errorCode }] : [] },
  });
  assert.equal(classifyFcmError(404, err("NOT_FOUND", "UNREGISTERED")), "invalid_token");
  assert.equal(classifyFcmError(403, err("PERMISSION_DENIED", "SENDER_ID_MISMATCH")), "invalid_token");
  assert.equal(classifyFcmError(400, err("INVALID_ARGUMENT", "INVALID_ARGUMENT", "The registration token is not a valid FCM registration token")), "invalid_token");
  assert.equal(classifyFcmError(400, err("INVALID_ARGUMENT", "INVALID_ARGUMENT", "Invalid JSON payload")), "error");
  assert.equal(classifyFcmError(503, err("UNAVAILABLE", "UNAVAILABLE")), "retry");
  assert.equal(classifyFcmError(429, err("RESOURCE_EXHAUSTED", "QUOTA_EXCEEDED")), "retry");
  assert.equal(classifyFcmError(401, err("UNAUTHENTICATED")), "error");
  assert.equal(classifyFcmError(500, null), "retry");
});

test("có ảnh: Android hiện ảnh; iPhone bật mutable-content + fcm_options.image để Notification Service Extension tải ảnh", () => {
  const body = buildFcmMessage("tok", { title: "Lan", body: "Chào", tag: "chat:c1", data: {}, image: "https://cdn.example.com/a.webp" });
  assert.equal(body.message.notification.image, "https://cdn.example.com/a.webp");
  assert.equal(body.message.apns.payload.aps["mutable-content"], 1);
  assert.equal(body.message.apns.fcm_options?.image, "https://cdn.example.com/a.webp");
  assert.equal(body.message.apns.payload.aps.sound, "default");
});

test("không có ảnh: không gửi trường ảnh, không bật mutable-content", () => {
  const body = buildFcmMessage("tok", { title: "Lan", body: "Chào", tag: "chat:c1", data: {} });
  assert.equal("image" in body.message.notification, false);
  assert.equal("mutable-content" in body.message.apns.payload.aps, false);
  assert.equal(body.message.apns.fcm_options, undefined);
});
