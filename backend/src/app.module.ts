import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { AdminController } from './admin/admin.controller';
import { AutomationService } from './admin/automation.service';
import { PublicController } from './admin/public.controller';
import { AuthController } from './auth/auth.controller';
import { ResetController } from './auth/reset.controller';
import { CommsController } from './comms/comms.controller';
import { CommsModule } from './comms/comms.service';
import { AgentsController } from './ops/agents.controller';
import { ApprovalsController } from './ops/approvals.controller';
import { ShiftsController } from './ops/shifts.controller';
import { GodamController } from './ops/godam.controller';
import { TripsController } from './ops/trips.controller';
import { RoutesController } from './ops/routes.controller';
import { PaymentsController } from './ops/payments.controller';
import { BrandsController } from './admin/brands.controller';
import { OwnDbController } from './admin/own-db.controller';
import { QuotesController } from './ops/quotes.controller';
import { TeamController } from './ops/team.controller';
import { AuthGuard } from './common/auth';
import { DbModule } from './common/db';
import { CallerThrottlerGuard } from './common/throttle';
import { CleanInterceptor, ErrorFilter } from './common/http';
import { AccountController } from './ops/account.controller';
import { DeliveryController } from './ops/delivery.controller';
import { InventoryController } from './ops/inventory.controller';
import { JobsController } from './ops/jobs.controller';
import { PortalController } from './ops/portal.controller';
import { ReportsController } from './ops/reports.controller';
import { RequestsController } from './ops/requests.controller';
import {
  EmiController,
  MoneyController,
  SalesController,
} from './ops/sales.controller';
import { SalesService } from './ops/sales.service';
import { StaffController } from './ops/staff.controller';
import { ResourcesModule } from './resources/resources';

@Module({
  imports: [
    DbModule,
    CommsModule,
    ResourcesModule,
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([
      { ttl: 60_000, limit: Number(process.env.THROTTLE_PER_MIN) || 600 },
    ]),
  ],
  controllers: [
    AuthController,
    ResetController,
    CommsController,
    TeamController,
    AgentsController,
    ApprovalsController,
    ShiftsController,
    GodamController,
    TripsController,
    RoutesController,
    PaymentsController,
    BrandsController,
    OwnDbController,
    QuotesController,
    PublicController,
    AdminController,
    AccountController,
    StaffController,
    SalesController,
    MoneyController,
    EmiController,
    InventoryController,
    JobsController,
    DeliveryController,
    ReportsController,
    PortalController,
    RequestsController,
  ],
  providers: [
    SalesService,
    AutomationService,
    { provide: APP_GUARD, useClass: CallerThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: CleanInterceptor },
    { provide: APP_FILTER, useClass: ErrorFilter },
  ],
})
export class AppModule {}
