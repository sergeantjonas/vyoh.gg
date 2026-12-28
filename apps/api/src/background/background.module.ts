import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { BackgroundWork } from './background-work.service';

@Module({ imports: [DiscoveryModule], providers: [BackgroundWork] })
export class BackgroundModule {}
