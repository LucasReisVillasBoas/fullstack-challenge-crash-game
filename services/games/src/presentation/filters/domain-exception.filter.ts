import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  InvalidBetAmountError,
  RoundNotAcceptingBetsError,
  RoundNotRunningError,
  BetAlreadyExistsError,
  BetAlreadySettledError,
  InvalidMultiplierError,
} from '../../domain/errors/game.errors';

type DomainError =
  | InvalidBetAmountError
  | RoundNotAcceptingBetsError
  | RoundNotRunningError
  | BetAlreadyExistsError
  | BetAlreadySettledError
  | InvalidMultiplierError;

/**
 * DomainExceptionFilter — maps domain errors to appropriate HTTP status codes.
 *
 * Prevents raw domain errors from propagating as 500 Internal Server Errors.
 */
@Catch(
  InvalidBetAmountError,
  RoundNotAcceptingBetsError,
  RoundNotRunningError,
  BetAlreadyExistsError,
  BetAlreadySettledError,
  InvalidMultiplierError,
)
export class DomainExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(DomainExceptionFilter.name);

  catch(exception: DomainError, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    const statusCode = this.resolveStatusCode(exception);

    this.logger.warn(`Domain error [${exception.name}]: ${exception.message}`);

    response.status(statusCode).json({
      statusCode,
      error: exception.name,
      message: exception.message,
    });
  }

  private resolveStatusCode(exception: DomainError): number {
    switch (exception.name) {
      case 'InvalidBetAmountError':
        return HttpStatus.UNPROCESSABLE_ENTITY; // 422
      case 'RoundNotAcceptingBetsError':
        return HttpStatus.CONFLICT; // 409
      case 'RoundNotRunningError':
        return HttpStatus.CONFLICT; // 409
      case 'BetAlreadyExistsError':
        return HttpStatus.CONFLICT; // 409
      case 'BetAlreadySettledError':
        return HttpStatus.CONFLICT; // 409
      case 'InvalidMultiplierError':
        return HttpStatus.BAD_REQUEST; // 400
      default:
        return HttpStatus.BAD_REQUEST; // 400
    }
  }
}
