import { type MiddlewareConsumer, Module, type NestModule } from "@nestjs/common";
import { UsageMiddleware } from "./common/usage.middleware";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { ScheduleModule } from "@nestjs/schedule";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { LoggerModule } from "nestjs-pino";
import { JwtAuthGuard, RolesGuard } from "./common/auth.guards";
import { ProblemFilter } from "./common/problem.filter";
import { InfraModule } from "./infra/infra.module";
import { AdminModule } from "./modules/admin/admin.module";
import { AiModule } from "./modules/ai/ai.module";
import { AttemptsModule } from "./modules/attempts/attempts.module";
import { AuthModule } from "./modules/auth/auth.module";
import { CommerceModule } from "./modules/commerce/commerce.module";
import { HealthModule } from "./modules/health/health.module";
import { LeaderboardsModule } from "./modules/leaderboards/leaderboards.module";
import { QuestionsModule } from "./modules/questions/questions.module";
import { TestsModule } from "./modules/tests/tests.module";

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.NODE_ENV === "production" ? "info" : "debug",
        // Never log secrets or personal data.
        redact: {
          paths: ["req.headers.authorization", "req.headers.cookie", "res.headers['set-cookie']", "req.body.password", "req.body.code", "req.body.email", "req.body.token"],
          censor: "[redacted]",
        },
        customProps: () => ({ service: "api" }),
      },
    }),
    // Baseline per-IP throttle; sensitive routes add stricter Redis limits in their services.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    ScheduleModule.forRoot(),
    InfraModule,
    AuthModule,
    TestsModule,
    QuestionsModule,
    AttemptsModule,
    LeaderboardsModule,
    AiModule,
    CommerceModule,
    AdminModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: ProblemFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(UsageMiddleware).forRoutes("*");
  }
}
