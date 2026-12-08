import { Body, Controller, Get, Headers, HttpCode, Module, Param, ParseUUIDPipe, Post, Req } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import type { RawBodyRequest } from "@nestjs/common";
import type { Request } from "express";
import { CheckoutQuoteInput, CreateOrderInput } from "@srp/contracts";
import { z } from "zod";
import { CurrentUser, Public, Roles, type AuthUser } from "../../common/auth.decorators";
import { AppError } from "../../common/errors";
import { zod } from "../../common/zod.pipe";
import { RazorpayProvider } from "../payments/razorpay.provider";
import { CommerceService } from "./commerce.service";
import { RevenueSplitService } from "./revenue-split.service";

const ConfirmInput = z.object({ providerOrderId: z.string().max(64), providerPaymentId: z.string().max(64), signature: z.string().regex(/^[a-f0-9]{64}$/) }).strict();

@Controller({ version: "1" })
class CommerceController {
  constructor(private readonly commerce: CommerceService) {}

  @Roles("STUDENT") @Post("checkout/quote") @HttpCode(200)
  quote(@CurrentUser() u: AuthUser, @Body(zod(CheckoutQuoteInput)) b: z.infer<typeof CheckoutQuoteInput>) { return this.commerce.quote(u.id, b.productId, b.couponCode); }

  @Roles("STUDENT") @Post("orders")
  order(@CurrentUser() u: AuthUser, @Body(zod(CreateOrderInput)) b: z.infer<typeof CreateOrderInput>, @Headers("idempotency-key") key?: string) {
    if (!key || !/^[A-Za-z0-9-]{16,64}$/.test(key)) throw new AppError("IDEMPOTENCY_KEY_REQUIRED");
    return this.commerce.createOrder(u.id, b.quoteId, key);
  }

  @Roles("STUDENT") @Post("orders/confirm") @HttpCode(200)
  confirm(@CurrentUser() u: AuthUser, @Body(zod(ConfirmInput)) b: z.infer<typeof ConfirmInput>) { return this.commerce.confirmClient(u.id, b); }

  @Get("tests/:id/access")
  access(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string) { return this.commerce.testAccess(u.id, id); }

  @Roles("COACH") @Get("coach/earnings")
  earnings(@CurrentUser() u: AuthUser) { return this.commerce.coachEarnings(u.id); }

  @Roles("ADMIN") @Get("admin/revenue/summary")
  revenue() { return this.commerce.revenueSummary(); }

  @Roles("STUDENT") @Get("orders")
  list(@CurrentUser() u: AuthUser) { return this.commerce.orders(u.id); }

  /** Signature-verified; the raw body is required for the HMAC so JSON parsing happens afterwards. */
  @Public() @SkipThrottle() @Post("webhooks/razorpay") @HttpCode(200)
  webhook(@Req() req: RawBodyRequest<Request>) {
    if (!req.rawBody) throw new AppError("RAW_BODY_MISSING", 400);
    return this.commerce.handleWebhook(req.rawBody, req.headers);
  }
}

@Module({ controllers: [CommerceController], providers: [CommerceService, RazorpayProvider, RevenueSplitService], exports: [RevenueSplitService, RazorpayProvider] })
export class CommerceModule {}
