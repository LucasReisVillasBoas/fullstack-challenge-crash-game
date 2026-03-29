import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import { WalletModule } from './wallet.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    MikroOrmModule.forRootAsync({
      useFactory: () => {
        const { default: config } = require('../mikro-orm.config');
        return config;
      },
    }),
    WalletModule,
  ],
})
export class AppModule {}
