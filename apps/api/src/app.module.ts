import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { AdminAccountsModule } from "./admin/admin-accounts.module";
import { AdminSteamGamesModule } from "./admin/admin-steam-games.module";
import { AuthModule } from "./auth/auth.module";
import { mayStartWork } from "./background/background-work.service";
import { BackgroundModule } from "./background/background.module";
import { DatabaseCheck } from "./health/database-check.service";
import { HealthController } from "./health/health.controller";
import { HomeModule } from "./home/home.module";
import { IdentityModule } from "./identity/identity.module";
import { ImgModule } from "./img/img.module";
import { LolModule } from "./lol/lol.module";
import { OgModule } from "./og/og.module";
import { PrismaModule } from "./prisma/prisma.module";
import { RecapModule } from "./recap/recap.module";
import { RiotModule } from "./riot/riot.module";
import { RumModule } from "./rum/rum.module";
import { StatusModule } from "./status/status.module";
import { SteamModule } from "./steam/steam.module";

@Module({
  imports: [
    ScheduleModule.forRoot({ cronJobs: mayStartWork() }),
    BackgroundModule,
    PrismaModule,
    AuthModule,
    IdentityModule,
    RiotModule,
    LolModule,
    ImgModule,
    OgModule,
    StatusModule,
    SteamModule,
    HomeModule,
    RecapModule,
    RumModule,
    AdminAccountsModule,
    AdminSteamGamesModule,
  ],
  controllers: [HealthController],
  providers: [DatabaseCheck],
})
export class AppModule {}
