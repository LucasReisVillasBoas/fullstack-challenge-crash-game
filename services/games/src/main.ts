import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { DomainExceptionFilter } from './presentation/filters/domain-exception.filter';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);

  // CORS
  app.enableCors({ origin: '*' });

  // Global validation pipe — transforms and validates incoming DTOs
  app.useGlobalPipes(
    new ValidationPipe({ transform: true, whitelist: true }),
  );

  // Global domain error filter — maps domain errors to HTTP status codes
  app.useGlobalFilters(new DomainExceptionFilter());

  // Swagger docs
  const config = new DocumentBuilder()
    .setTitle('Games Service')
    .setDescription('Crash Game — Games microservice REST API')
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  const port = process.env.PORT ?? 4001;
  await app.listen(port, '0.0.0.0');
  console.log(`Games service running on http://0.0.0.0:${port}`);
  console.log(`Swagger docs at http://0.0.0.0:${port}/api/docs`);
}

bootstrap();
