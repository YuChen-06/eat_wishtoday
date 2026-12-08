import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import pg from "pg";
import { lock, withTx } from "../commands.js";
import { adminIdentityEmail, adminPasswordMaxLength, adminPasswordMinLength, normalizeAdminUsername } from "./admin-credentials.js";

const usage = "Usage: admin-credential-command.js create|rotate|revoke USERNAME. Pipe the password to stdin for create or rotate.";

async function readPassword() {
  if (process.stdin.isTTY) throw new Error("A protected stdin pipe is required");
  let bytes = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > adminPasswordMaxLength * 4 + 2) throw new Error("Invalid password");
    chunks.push(chunk);
  }
  const password = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)).replace(/\r?\n$/, "");
  if (password.length < adminPasswordMinLength || password.length > adminPasswordMaxLength || /[\0\r\n]/.test(password)) {
    throw new Error("Invalid password");
  }
  return password;
}

async function main() {
  const [command, input, ...extra] = process.argv.slice(2);
  const username = input && normalizeAdminUsername(input);
  const { DATABASE_URL, SCHOOL_ID } = process.env;
  if (!DATABASE_URL || !SCHOOL_ID || !username || extra.length || !["create", "rotate", "revoke"].includes(command)) {
    process.stderr.write(`${usage}\nDATABASE_URL and SCHOOL_ID are required.\n`);
    return 1;
  }

  const email = adminIdentityEmail(username);
  const passwordHash = command === "revoke" ? null : await hashPassword(await readPassword());
  const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 1 });
  try {
    await withTx(pool, async (client) => {
      await lock(client, email);
      if (command === "create") {
        const authId = `admin-${randomUUID()}`;
        const label = "管理员";
        await client.query("INSERT INTO auth_user(id,name,email) VALUES($1,$2,$3)", [authId, label, email]);
        const applicationUser = await client.query<{ id: string }>(
          "INSERT INTO users(school_id,nickname,auth_user_id) SELECT id,$2,$3 FROM schools WHERE id=$1 AND enabled AND archived_at IS NULL RETURNING id",
          [SCHOOL_ID, label, authId],
        );
        const user = applicationUser.rows[0];
        if (!user) throw new Error("Configured school is unavailable");
        await client.query("INSERT INTO auth_account(id,account_id,provider_id,user_id,password) VALUES($1,$2,'credential',$2,$3)", [randomUUID(), authId, passwordHash]);
        const grant = await client.query(
          "INSERT INTO admin_grants(user_id,role_id,school_id,scope_kind) SELECT $1,id,$2,'school' FROM roles WHERE code='catalog_manager'",
          [user.id, SCHOOL_ID],
        );
        if (!grant.rowCount) throw new Error("Catalog manager role is missing");
        return;
      }

      const account = await client.query<{ user_id: string }>(
        `UPDATE auth_account aa SET password=$3, updated_at=now()
         FROM auth_user au JOIN users u ON u.auth_user_id=au.id
         WHERE au.email=$1 AND u.school_id=$2 AND au.id LIKE 'admin-%'
           AND aa.provider_id='credential' AND aa.user_id=au.id AND aa.account_id=au.id
         RETURNING aa.user_id`,
        [email, SCHOOL_ID, passwordHash],
      );
      const updated = account.rows[0];
      if (!updated) throw new Error("Admin credential is missing");
      await client.query("DELETE FROM auth_session WHERE user_id=$1", [updated.user_id]);
    });
  } finally {
    await pool.end();
  }
  process.stdout.write("Admin credential updated.\n");
  return 0;
}

try {
  process.exitCode = await main();
} catch {
  process.stderr.write("Admin credential update failed. Check the school, account state, database access and password input.\n");
  process.exitCode = 1;
}
