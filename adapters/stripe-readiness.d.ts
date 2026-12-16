/** Review common buyer and invoice fields locally. An empty list does not establish compliance. */
export declare function checkStripeReadiness(invoice: unknown): {draft:boolean;issues:{field:string;fix:string}[]};
