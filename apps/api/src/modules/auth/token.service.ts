import { Injectable } from "@nestjs/common";
import { importPKCS8, importSPKI, jwtVerify, SignJWT, type CryptoKey } from "jose";
import { env } from "../../config/env";
import type { AuthUser, RoleName } from "../../common/auth.decorators";
import { Errors } from "../../common/errors";

/** Ed25519-signed (EdDSA) short-lived access tokens. Refresh tokens are opaque and live in the DB. */
@Injectable()
export class TokenService {
  private privateKey?: CryptoKey;
  private publicKey?: CryptoKey;

  private async keys() {
    if (!this.privateKey || !this.publicKey) {
      const e = env();
      this.privateKey = await importPKCS8(Buffer.from(e.JWT_PRIVATE_KEY_PEM_B64, "base64").toString("utf8"), "EdDSA");
      this.publicKey = await importSPKI(Buffer.from(e.JWT_PUBLIC_KEY_PEM_B64, "base64").toString("utf8"), "EdDSA");
    }
    return { privateKey: this.privateKey, publicKey: this.publicKey };
  }

  async signAccessToken(user: AuthUser): Promise<string> {
    const { privateKey } = await this.keys();
    return new SignJWT({ roles: user.roles, sid: user.sessionId, lang: user.lang })
      .setProtectedHeader({ alg: "EdDSA", kid: "k1" })
      .setSubject(user.id)
      .setIssuer(env().JWT_ISSUER)
      .setAudience("srp-api")
      .setIssuedAt()
      .setExpirationTime(`${env().ACCESS_TOKEN_TTL_SECONDS}s`)
      .sign(privateKey);
  }

  async verifyAccessToken(token: string): Promise<AuthUser> {
    const { publicKey } = await this.keys();
    try {
      const { payload } = await jwtVerify(token, publicKey, { issuer: env().JWT_ISSUER, audience: "srp-api", algorithms: ["EdDSA"] });
      if (!payload.sub || typeof payload.sid !== "string" || !Array.isArray(payload.roles)) throw new Error("bad claims");
      return { id: payload.sub, roles: payload.roles as RoleName[], sessionId: payload.sid, lang: payload.lang === "hi" ? "hi" : "en" };
    } catch {
      throw Errors.unauthorized();
    }
  }
}
