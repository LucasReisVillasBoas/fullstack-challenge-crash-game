import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createRemoteJWKSet, jwtVerify } from 'jose';

export interface AuthenticatedUser {
  playerId: string;
  username: string;
}

/**
 * KeycloakJwtGuard — validates a Bearer JWT using Keycloak's public JWKs.
 *
 * On success, injects `req.user = { playerId, username }` where:
 *   - playerId  = JWT `sub` claim (Keycloak user UUID)
 *   - username  = JWT `preferred_username` claim
 *
 * On failure, throws UnauthorizedException.
 */
@Injectable()
export class KeycloakJwtGuard implements CanActivate {
  private readonly logger = new Logger(KeycloakJwtGuard.name);
  private jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

  constructor(private readonly configService: ConfigService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const request = context.switchToHttp().getRequest<any>();
    const token = this.extractToken(request);

    if (!token) {
      throw new UnauthorizedException('Missing Authorization header.');
    }

    try {
      const jwks = this.getJwks();
      const { payload } = await jwtVerify(token, jwks, {
        algorithms: ['RS256'],
      });

      const sub = payload.sub;
      const preferred_username = payload['preferred_username'] as
        | string
        | undefined;

      if (!sub) {
        throw new UnauthorizedException('JWT missing sub claim.');
      }

      request.user = {
        playerId: sub,
        username: preferred_username ?? sub,
      } satisfies AuthenticatedUser;

      return true;
    } catch (err) {
      this.logger.warn(`JWT validation failed: ${(err as Error).message}`);
      throw new UnauthorizedException('Invalid or expired token.');
    }
  }

  private extractToken(request: { headers: { authorization?: string } }): string | null {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return null;
    }
    return authHeader.slice(7).trim();
  }

  private getJwks(): ReturnType<typeof createRemoteJWKSet> {
    if (!this.jwks) {
      const keycloakUrl =
        this.configService.get<string>('KEYCLOAK_URL') ??
        'http://localhost:8080';
      const realm =
        this.configService.get<string>('KEYCLOAK_REALM') ?? 'crash-game';
      const jwksUri = `${keycloakUrl}/realms/${realm}/protocol/openid-connect/certs`;
      this.logger.log(`JWKs URI: ${jwksUri}`);
      this.jwks = createRemoteJWKSet(new URL(jwksUri));
    }
    return this.jwks;
  }
}
