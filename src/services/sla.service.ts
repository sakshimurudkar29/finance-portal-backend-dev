export const slaService = {
  async checkSla(leadId: string, slaConfig: any) {
    return { status: "success", checkedAt: new Date(), escalationFired: false };
  }
};
