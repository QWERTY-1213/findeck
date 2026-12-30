/**
 * FinDeck Wave 1A Edge Function Entrypoint (Deno Runtime wrapper).
 * Wires Wave 1A-Core shared foundation + Wave 1A-Inbox Quarantine Submission Airlock.
 */

// @ts-expect-error Deno JSR import resolved by Supabase Edge Runtime
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { createFinDeckHandler } from './handler.ts';
import { handleInboxRoutes } from './inbox.ts';
import { STORAGE_WRITE_CUTOFF_MS } from './security.ts';

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

const handler = createFinDeckHandler({
  env: Deno.env,
  createClient: (url, serviceKey) =>
    createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        // Hard kernel-level AbortSignal timeout on every Storage/PostgREST HTTP call
        // (composes with any caller signal via AbortSignal.any so deadlines can never be bypassed)
        fetch: (input: RequestInfo | URL, init?: RequestInit) => {
          const timeoutSig = AbortSignal.timeout(STORAGE_WRITE_CUTOFF_MS);
          const combined =
            init?.signal && typeof AbortSignal.any === 'function'
              ? AbortSignal.any([init.signal, timeoutSig])
              : timeoutSig;
          return fetch(input, { ...init, signal: combined });
        },
      },
    }),
  inboxRouteHandler: handleInboxRoutes,
  inboxEnabled: true,
});

Deno.serve(handler);
