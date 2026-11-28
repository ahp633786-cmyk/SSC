import { PipeTransform } from "@nestjs/common";
import type { ZodTypeAny, z } from "zod";

/** Validates and strips input with a shared Zod contract. Throws ZodError -> 422. */
export class ZodPipe<T extends ZodTypeAny> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}
  transform(value: unknown): z.infer<T> {
    return this.schema.parse(value);
  }
}
export const zod = <T extends ZodTypeAny>(schema: T) => new ZodPipe(schema);
