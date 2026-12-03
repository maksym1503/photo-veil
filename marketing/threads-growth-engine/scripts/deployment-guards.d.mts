export function parseWranglerConfig(text:string):any;
export function certifyFreeSubscriptions(response: unknown): {
  id: string;
  ratePlan: string;
  price: number;
  source: string;
  complete: boolean;
};
export function assertDedicatedConfig(config: unknown, accountId: string): void;
export function assertExistingReview(
  settings: unknown,
  record: unknown,
  accountId: string,
  databaseId: string,
): void;
