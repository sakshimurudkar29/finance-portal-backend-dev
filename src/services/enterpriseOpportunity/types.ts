export type OpportunityTypeEnum =
  | "NEW_BUSINESS"
  | "RENEWAL"
  | "EXPANSION"
  | "CROSS_SELL"
  | "UPSELL";

export type ChannelTypeEnum =
  | "DIRECT"
  | "RESELLER"
  | "DISTRIBUTOR"
  | "REFERRAL"
  | "CO_SELL"
  | "SYSTEM_INTEGRATOR";

export interface SharedOwnerInput {
  userId: string;
  role?: string;
  splitPercentage: number;
}

export interface SharedOwnerDetail {
  id: string;
  dealId: string;
  userId: string;
  user?: {
    id: string;
    name: string;
    email: string;
  };
  role: string;
  splitPercentage: number;
  createdAt: Date;
}

export interface EnterpriseOpportunityInput {
  opportunityType?: OpportunityTypeEnum;
  region?: string | null;
  legalEntityId?: string | null;
  channelType?: ChannelTypeEnum;
  partnerId?: string | null;
  partnerName?: string | null;
  partnerSplitPercentage?: number;
  parentSubscriptionId?: string | null;
  productId?: string | null;
  sharedOwners?: SharedOwnerInput[];
}

