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
export function certifyPlanEvidence(response:unknown,attestation:unknown,accountId:string,now?:number):unknown;
export function certifyDashboardPlanEvidence(evidence:unknown,accountId:string,now?:number):{ratePlan:string;price:number;source:string;accountId:string;observedAt:string;apiVerified:boolean;documentSha256:string};
