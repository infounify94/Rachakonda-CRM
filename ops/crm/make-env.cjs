const fs = require("node:fs");
const bcrypt = require("bcryptjs");
const crypto = require("node:crypto");

const [email, password] = fs.readFileSync(0, "utf8").split("\n");
if (!/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) || email.length > 180 ||
    password.length < 16 || Buffer.byteLength(password) > 72) {
  throw Error("Use lowercase email and 16+ password characters (max 72 bytes).");
}
const random = () => crypto.randomBytes(32).toString("hex");
const origin = "https://crm.rachakondasolutions.com";
const dbUrl = "postgresql://rscrm@localhost/rscrm?host=/var/run/postgresql&schema=public&connection_limit=5";
const hashB64 = Buffer.from(bcrypt.hashSync(password, 12)).toString("base64");

if (fs.existsSync(".env")) {
  const realPath = fs.realpathSync(".env");
  const lines = fs.readFileSync(realPath, "utf8")
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith("CRM_ADMIN_EMAIL=") && !line.startsWith("CRM_INITIAL_HASH_B64="));
  lines.push("CRM_ADMIN_EMAIL=" + email);
  lines.push("CRM_INITIAL_HASH_B64=" + hashB64);
  fs.writeFileSync(realPath, lines.join("\n") + "\n", { mode: 0o600 });
} else {
  const env = {
    DATABASE_URL: dbUrl,
    CRM_AUTH_MODE: "staff",
    CRM_ORIGIN: origin,
    NEXT_PUBLIC_APP_URL: origin,
    NEXT_PUBLIC_APP_NAME: "Rachakonda CRM",
    CRM_ADMIN_EMAIL: email,
    CRM_INITIAL_HASH_B64: hashB64,
    JWT_ACCESS_SECRET: random(),
    JWT_REFRESH_SECRET: random(),
    TELEPHONY_PROVIDER: "sandbox",
  };
  const data = Object.entries(env).map(([k, v]) => k + "=" + v).join("\n") + "\n";
  fs.writeFileSync(".env", data, { flag: "wx", mode: 0o600 });
}
