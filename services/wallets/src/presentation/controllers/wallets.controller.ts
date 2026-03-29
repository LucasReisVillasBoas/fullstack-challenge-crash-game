import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { HealthCheckResponseDto } from '../dtos/health-check-response.dto';

@ApiTags('health')
@Controller()
export class WalletsController {
  @Get('health')
  @ApiOperation({ summary: 'Health check' })
  @ApiResponse({ status: 200, description: 'Service is healthy.' })
  check(): HealthCheckResponseDto {
    return { status: 'ok', service: 'wallets' };
  }
}
