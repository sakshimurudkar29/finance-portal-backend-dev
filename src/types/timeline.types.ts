export type TimelineSource =
  | "ACTIVITY"
  | "EMAIL"
  | "CALL"
  | "MEETING"
  | "WHATSAPP"
  | "NOTE";

export interface TimelineItem {
  id: string;
  source: TimelineSource;
  type: string;
  title: string;
  description: string;
  actor: {
    id?: string | null;
    name?: string | null;
  };
  timestamp: Date;
  metadata?: any;
}

export interface TimelineResponse {
  data: TimelineItem[];
  pagination: {
    limit: number;
    nextCursor: string | null;
    hasNext: boolean;
  };
}