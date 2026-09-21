/**
 * Central Notification Telemetry and Metrics Service
 * Tracks pipeline throughput, suppression rates, delivery counts by channel, and latencies.
 */

export interface NotificationMetricsSnapshot {
  eventsIngested: number;
  eventsProcessed: number;
  eventsFailed: number;
  eventsSkippedDuplicate: number;
  notificationsCreated: number;
  suppression: {
    byRule: number;
    bySelfAction: number;
    byPreferenceOrQuietHours: number;
    byDedupe: number;
    noRecipients: number;
  };
  channelDeliveries: {
    inApp: number;
    email: number;
    push: number;
    whatsapp: number;
  };
  realtimeDispatches: number;
  lastEventAt: string | null;
}

class NotificationMetricsService {
  private metrics: NotificationMetricsSnapshot = {
    eventsIngested: 0,
    eventsProcessed: 0,
    eventsFailed: 0,
    eventsSkippedDuplicate: 0,
    notificationsCreated: 0,
    suppression: {
      byRule: 0,
      bySelfAction: 0,
      byPreferenceOrQuietHours: 0,
      byDedupe: 0,
      noRecipients: 0,
    },
    channelDeliveries: {
      inApp: 0,
      email: 0,
      push: 0,
      whatsapp: 0,
    },
    realtimeDispatches: 0,
    lastEventAt: null,
  };

  recordIngest(): void {
    this.metrics.eventsIngested++;
    this.metrics.lastEventAt = new Date().toISOString();
  }

  recordProcessed(notificationsCount: number): void {
    this.metrics.eventsProcessed++;
    this.metrics.notificationsCreated += notificationsCount;
  }

  recordFailed(): void {
    this.metrics.eventsFailed++;
  }

  recordSkippedDuplicate(): void {
    this.metrics.eventsSkippedDuplicate++;
  }

  recordSuppression(reason: keyof NotificationMetricsSnapshot["suppression"]): void {
    if (this.metrics.suppression[reason] !== undefined) {
      this.metrics.suppression[reason]++;
    }
  }

  recordChannelDelivery(channel: "IN_APP" | "EMAIL" | "PUSH" | "WHATSAPP" | string): void {
    const normalized = channel.toUpperCase();
    if (normalized === "IN_APP") {
      this.metrics.channelDeliveries.inApp++;
    } else if (normalized === "EMAIL") {
      this.metrics.channelDeliveries.email++;
    } else if (normalized === "PUSH") {
      this.metrics.channelDeliveries.push++;
    } else if (normalized === "WHATSAPP") {
      this.metrics.channelDeliveries.whatsapp++;
    }
  }

  recordRealtimeDispatch(): void {
    this.metrics.realtimeDispatches++;
  }

  getMetrics(): NotificationMetricsSnapshot {
    return { ...this.metrics };
  }

  reset(): void {
    this.metrics = {
      eventsIngested: 0,
      eventsProcessed: 0,
      eventsFailed: 0,
      eventsSkippedDuplicate: 0,
      notificationsCreated: 0,
      suppression: {
        byRule: 0,
        bySelfAction: 0,
        byPreferenceOrQuietHours: 0,
        byDedupe: 0,
        noRecipients: 0,
      },
      channelDeliveries: {
        inApp: 0,
        email: 0,
        push: 0,
        whatsapp: 0,
      },
      realtimeDispatches: 0,
      lastEventAt: null,
    };
  }
}

export const notificationMetrics = new NotificationMetricsService();
