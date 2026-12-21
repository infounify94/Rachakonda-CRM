const fs = require("node:fs");
const bcrypt = require("bcryptjs");
const crypto = require("node:crypto");

const [email, password, dbPass] = fs.readFileSync(0, "utf8").split("\n");
if (!/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) || email.length > 180 ||
    password.length < 16 || Buffer.byteLength(password) > 72 || !/^[0-9a-f]{48}$/.test(dbPass)) {
  throw Error("Use lowercase email, 16+ password characters (max 72 bytes), 48 hex database password.");
}
const random = () => crypto.randomBytes(32).toString("hex");
const origin = "https://crm.rachakondasolutions.com";
const env = {
  DATABASE_URL: "postgresql://rscrm:" + dbPass + "@127.0.0.1:5432/rscrm?schema=public&connection_limit=5",
  CRM_AUTH_MODE: "staff",
  CRM_ORIGIN: origin,
  NEXT_PUBLIC_APP_URL: origin,
  NEXT_PUBLIC_APP_NAME: "Rachakonda CRM",
  CRM_ADMIN_EMAIL: email,
  CRM_INITIAL_HASH_B64: Buffer.from(bcrypt.hashSync(password, 12)).toString("base64"),
  JWT_ACCESS_SECRET: random(),
  JWT_REFRESH_SECRET: random(),
  TELEPHONY_PROVIDER: "sandbox",
};
const data = Object.entries(env).map(([k,v]) => k + "=" + v).join("\n") + "\n";
fs.writeFileSync(".env", data, {flag:"wx",mode:0o600});
