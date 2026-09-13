import { AppError } from "../../../shared/error";
import { LeadIngestionChannel } from "../../../contracts/leadIngestion.contract";
import { ChannelAdapter } from "./base.adapter";
import { FormsAdapter } from "./forms.adapter";
import { WebsiteAdapter } from "./website.adapter";
import { ChatAdapter } from "./chat.adapter";
import { CallsAdapter } from "./calls.adapter";
import { WhatsAppAdapter } from "./whatsapp.adapter";
import { ReferralsAdapter } from "./referrals.adapter";
import { ImportsAdapter } from "./imports.adapter";

export * from "./base.adapter";
export * from "./forms.adapter";
export * from "./website.adapter";
export * from "./chat.adapter";
export * from "./calls.adapter";
export * from "./whatsapp.adapter";
export * from "./referrals.adapter";
export * from "./imports.adapter";

export class ChannelAdapterRegistry {
  private adapters: Map<LeadIngestionChannel, ChannelAdapter> = new Map();

  constructor() {
    this.register(new FormsAdapter());
    this.register(new WebsiteAdapter());
    this.register(new ChatAdapter());
    this.register(new CallsAdapter());
    this.register(new WhatsAppAdapter());
    this.register(new ReferralsAdapter());
    this.register(new ImportsAdapter());
  }

  register(adapter: ChannelAdapter): void {
    this.adapters.set(adapter.channel, adapter);
  }

  getAdapter(channelOrSource: string): ChannelAdapter {
    const upper = channelOrSource.toUpperCase();

    // Direct channel match
    if (this.adapters.has(upper as LeadIngestionChannel)) {
      return this.adapters.get(upper as LeadIngestionChannel)!;
    }

    // Supported source check
    for (const adapter of this.adapters.values()) {
      if (adapter.supports(upper)) {
        return adapter;
      }
    }

    throw AppError.badRequest(
      `Unsupported lead ingestion channel/source "${channelOrSource}". Supported channels: FORMS, WEBSITE, CHAT, CALLS, WHATSAPP, REFERRALS, IMPORTS.`
    );
  }

  allAdapters(): ChannelAdapter[] {
    return Array.from(this.adapters.values());
  }
}

export const channelAdapterRegistry = new ChannelAdapterRegistry();
