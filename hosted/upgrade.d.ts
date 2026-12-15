export declare function upgrade(args: string[], version: string): Promise<number>;
export declare function assess(feed: unknown, installed: string): { installed: string; current: string; covered: boolean; upgradeAvailable: boolean; notices: unknown[] };
