/**
 * SMS port (Story 12). No provider is chosen yet, so no adapter is registered
 * and `smsSender()` returns null. To add one: implement SmsSender in
 * server/adapters/sms/ and register it under its SMS_PROVIDER name.
 */
export interface SmsSender {
  /** Resolves to false when the provider did not accept the message. */
  send(phone: string, message: string): Promise<boolean>;
}

export interface SmsConfig {
  apiUrl: string;
  apiKey: string;
  senderId: string;
}

export type SmsProviderFactory = (config: SmsConfig) => SmsSender;

const providers = new Map<string, SmsProviderFactory>();

export function registerSmsProvider(name: string, factory: SmsProviderFactory): void {
  providers.set(name, factory);
}

export function smsSender(env: NodeJS.ProcessEnv = process.env): SmsSender | null {
  const factory = providers.get(env.SMS_PROVIDER ?? "");
  if (!factory || !env.SMS_API_KEY) return null;
  return factory({
    apiUrl: env.SMS_API_URL ?? "",
    apiKey: env.SMS_API_KEY,
    senderId: env.SMS_SENDER_ID ?? "BATKA",
  });
}
