import type {createInvoiceTracker} from '../dist/index.js';
import type {OutcomeTracker,OutcomeSource,OutcomeContext,Observation} from './outcomes.js';
type Local=ReturnType<typeof createInvoiceTracker>;
type Health=ReturnType<Local['report']>;
type Band='low'|'mixed'|'high';
export declare function createResolutionMonitor(): {
  track: Local['track'];
  record(xml:Parameters<Local['track']>[0],source:OutcomeSource,event:unknown,options:OutcomeContext & {revisionMatched:true}):Observation;
  report():Omit<Health,'rules'> & {
    rules:Array<Health['rules'][number] & {accepted:number;rejected:number}>;
    signals:ReturnType<OutcomeTracker['stats']>;
  };
  finish():Promise<Finished<ReturnType<ReturnType<typeof createResolutionMonitor>["report"]>>>;
  preview():{schema:1;rows:Array<{rule:string;clearance:Band;buyer?:Band}>};
  contribute(options:{apiKey:string;ownerConsent:boolean;production:boolean}):Promise<{status:'disabled'|'insufficient'|'monthly_limit'|'submitted'}>;
  recommendations():Promise<Array<{rule:string;open:number;prevention:string;evidence:null|{month:string;clearance:Band;buyer?:Band}}>>;
  clear():void;
};
type Summary=ReturnType<ReturnType<typeof createResolutionMonitor>['preview']>;
type Finished<T>={report:T;status:'disabled'|'insufficient'|'unconfirmed'|'monthly_limit'|'submitted';
  benchmarks:Array<{rule:string;local:Band;month:string|null;group:Band|null;
    comparison:'unavailable'|'same_range'|'lower_range'|'higher_range';prevention:string}>};
type Session=ReturnType<typeof import('../dist/index.js').createValidationSession>;
export declare function createProjectSession():Session & {
  preview():Summary;
  finish():Promise<Finished<ReturnType<Session['report']>>>;
};
