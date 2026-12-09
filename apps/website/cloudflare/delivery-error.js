// Only local stage and reason labels may reach the production log.
export class DeliveryError extends Error {
  constructor(stage, reason) {
    super(stage + ' ' + reason);
    this.diagnostic = { stage, reason };
  }
}
