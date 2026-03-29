import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import { GameModule } from './game.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    MikroOrmModule.forRootAsync({
      useFactory: () => {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { default: config } = require('../mikro-orm.config');
        return config;
      },
    }),
    GameModule,
  ],
})
export class AppModule {}
