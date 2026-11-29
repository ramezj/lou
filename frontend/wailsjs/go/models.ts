export namespace agent {
	
	export class ApprovalOption {
	    decision: string;
	    label: string;
	
	    static createFrom(source: any = {}) {
	        return new ApprovalOption(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.decision = source["decision"];
	        this.label = source["label"];
	    }
	}
	export class FileChange {
	    path: string;
	    kind: string;
	    diff?: string;
	    oldText?: string;
	    newText?: string;
	    movePath?: string;
	
	    static createFrom(source: any = {}) {
	        return new FileChange(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.kind = source["kind"];
	        this.diff = source["diff"];
	        this.oldText = source["oldText"];
	        this.newText = source["newText"];
	        this.movePath = source["movePath"];
	    }
	}
	export class ToolCall {
	    kind: string;
	    name: string;
	    title: string;
	    input?: Record<string, any>;
	    command?: string;
	    paths?: string[];
	    changes?: FileChange[];
	    output?: string;
	    exitCode?: number;
	
	    static createFrom(source: any = {}) {
	        return new ToolCall(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.name = source["name"];
	        this.title = source["title"];
	        this.input = source["input"];
	        this.command = source["command"];
	        this.paths = source["paths"];
	        this.changes = this.convertValues(source["changes"], FileChange);
	        this.output = source["output"];
	        this.exitCode = source["exitCode"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ApprovalRequest {
	    id: string;
	    itemId?: string;
	    tool: ToolCall;
	    reason?: string;
	    options: ApprovalOption[];
	
	    static createFrom(source: any = {}) {
	        return new ApprovalRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.itemId = source["itemId"];
	        this.tool = this.convertValues(source["tool"], ToolCall);
	        this.reason = source["reason"];
	        this.options = this.convertValues(source["options"], ApprovalOption);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class Decision {
	    kind: string;
	    message?: string;
	
	    static createFrom(source: any = {}) {
	        return new Decision(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.message = source["message"];
	    }
	}
	export class ApprovalResolution {
	    approvalId: string;
	    decision: Decision;
	
	    static createFrom(source: any = {}) {
	        return new ApprovalResolution(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.approvalId = source["approvalId"];
	        this.decision = this.convertValues(source["decision"], Decision);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PermissionMode {
	    id: string;
	    label: string;
	    description?: string;
	    danger?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new PermissionMode(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.description = source["description"];
	        this.danger = source["danger"];
	    }
	}
	export class Capabilities {
	    resume: boolean;
	    interrupt: boolean;
	    images: boolean;
	    reasoning: boolean;
	    permissionModes: PermissionMode[];
	
	    static createFrom(source: any = {}) {
	        return new Capabilities(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.resume = source["resume"];
	        this.interrupt = source["interrupt"];
	        this.images = source["images"];
	        this.reasoning = source["reasoning"];
	        this.permissionModes = this.convertValues(source["permissionModes"], PermissionMode);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class Delta {
	    field: string;
	    text: string;
	
	    static createFrom(source: any = {}) {
	        return new Delta(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.field = source["field"];
	        this.text = source["text"];
	    }
	}
	export class Effort {
	    id: string;
	    label: string;
	    description?: string;
	
	    static createFrom(source: any = {}) {
	        return new Effort(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.description = source["description"];
	    }
	}
	export class ErrorInfo {
	    message: string;
	    fatal: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ErrorInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.message = source["message"];
	        this.fatal = source["fatal"];
	    }
	}
	export class TurnResult {
	    status: string;
	    durationMs?: number;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new TurnResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.status = source["status"];
	        this.durationMs = source["durationMs"];
	        this.error = source["error"];
	    }
	}
	export class Usage {
	    inputTokens: number;
	    outputTokens: number;
	    cacheReadTokens: number;
	    cacheWriteTokens: number;
	    costUsd?: number;
	
	    static createFrom(source: any = {}) {
	        return new Usage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.inputTokens = source["inputTokens"];
	        this.outputTokens = source["outputTokens"];
	        this.cacheReadTokens = source["cacheReadTokens"];
	        this.cacheWriteTokens = source["cacheWriteTokens"];
	        this.costUsd = source["costUsd"];
	    }
	}
	export class Item {
	    id: string;
	    kind: string;
	    status: string;
	    role?: string;
	    text?: string;
	    tool?: ToolCall;
	
	    static createFrom(source: any = {}) {
	        return new Item(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.kind = source["kind"];
	        this.status = source["status"];
	        this.role = source["role"];
	        this.text = source["text"];
	        this.tool = this.convertValues(source["tool"], ToolCall);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SessionInfo {
	    providerSessionId: string;
	    model?: string;
	    cwd?: string;
	    permissionMode?: string;
	
	    static createFrom(source: any = {}) {
	        return new SessionInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.providerSessionId = source["providerSessionId"];
	        this.model = source["model"];
	        this.cwd = source["cwd"];
	        this.permissionMode = source["permissionMode"];
	    }
	}
	export class Event {
	    threadId: string;
	    seq: number;
	    // Go type: time
	    time: any;
	    kind: string;
	    turnId?: string;
	    itemId?: string;
	    session?: SessionInfo;
	    item?: Item;
	    delta?: Delta;
	    approval?: ApprovalRequest;
	    resolution?: ApprovalResolution;
	    usage?: Usage;
	    turn?: TurnResult;
	    error?: ErrorInfo;
	
	    static createFrom(source: any = {}) {
	        return new Event(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.threadId = source["threadId"];
	        this.seq = source["seq"];
	        this.time = this.convertValues(source["time"], null);
	        this.kind = source["kind"];
	        this.turnId = source["turnId"];
	        this.itemId = source["itemId"];
	        this.session = this.convertValues(source["session"], SessionInfo);
	        this.item = this.convertValues(source["item"], Item);
	        this.delta = this.convertValues(source["delta"], Delta);
	        this.approval = this.convertValues(source["approval"], ApprovalRequest);
	        this.resolution = this.convertValues(source["resolution"], ApprovalResolution);
	        this.usage = this.convertValues(source["usage"], Usage);
	        this.turn = this.convertValues(source["turn"], TurnResult);
	        this.error = this.convertValues(source["error"], ErrorInfo);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	export class Model {
	    id: string;
	    name: string;
	    description?: string;
	    efforts?: Effort[];
	    defaultEffort?: string;
	
	    static createFrom(source: any = {}) {
	        return new Model(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.description = source["description"];
	        this.efforts = this.convertValues(source["efforts"], Effort);
	        this.defaultEffort = source["defaultEffort"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class ProviderInfo {
	    id: string;
	    name: string;
	    kind: string;
	    description?: string;
	
	    static createFrom(source: any = {}) {
	        return new ProviderInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.description = source["description"];
	    }
	}
	
	export class Status {
	    available: boolean;
	    version?: string;
	    message?: string;
	
	    static createFrom(source: any = {}) {
	        return new Status(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.available = source["available"];
	        this.version = source["version"];
	        this.message = source["message"];
	    }
	}
	
	

}

export namespace gitinfo {
	
	export class Info {
	    repo: boolean;
	    branch: string;
	    worktree: boolean;
	
	    static createFrom(source: any = {}) {
	        return new Info(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.repo = source["repo"];
	        this.branch = source["branch"];
	        this.worktree = source["worktree"];
	    }
	}

}

export namespace main {
	
	export class DataInfo {
	    path: string;
	    bytes: number;
	    threads: number;
	
	    static createFrom(source: any = {}) {
	        return new DataInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.bytes = source["bytes"];
	        this.threads = source["threads"];
	    }
	}
	export class ProviderView {
	    info: agent.ProviderInfo;
	    status: agent.Status;
	    capabilities: agent.Capabilities;
	    models: agent.Model[];
	
	    static createFrom(source: any = {}) {
	        return new ProviderView(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.info = this.convertValues(source["info"], agent.ProviderInfo);
	        this.status = this.convertValues(source["status"], agent.Status);
	        this.capabilities = this.convertValues(source["capabilities"], agent.Capabilities);
	        this.models = this.convertValues(source["models"], agent.Model);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace store {
	
	export class Thread {
	    id: string;
	    title: string;
	    providerId: string;
	    model: string;
	    permissionMode: string;
	    effort: string;
	    cwd: string;
	    providerSessionId: string;
	    // Go type: time
	    createdAt: any;
	    // Go type: time
	    updatedAt: any;
	
	    static createFrom(source: any = {}) {
	        return new Thread(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.title = source["title"];
	        this.providerId = source["providerId"];
	        this.model = source["model"];
	        this.permissionMode = source["permissionMode"];
	        this.effort = source["effort"];
	        this.cwd = source["cwd"];
	        this.providerSessionId = source["providerSessionId"];
	        this.createdAt = this.convertValues(source["createdAt"], null);
	        this.updatedAt = this.convertValues(source["updatedAt"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace threads {
	
	export class NewThread {
	    providerId: string;
	    model: string;
	    permissionMode: string;
	    effort: string;
	    cwd: string;
	    title: string;
	    worktree: boolean;
	    worktreeFrom: string;
	    branchPrefix: string;
	
	    static createFrom(source: any = {}) {
	        return new NewThread(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.providerId = source["providerId"];
	        this.model = source["model"];
	        this.permissionMode = source["permissionMode"];
	        this.effort = source["effort"];
	        this.cwd = source["cwd"];
	        this.title = source["title"];
	        this.worktree = source["worktree"];
	        this.worktreeFrom = source["worktreeFrom"];
	        this.branchPrefix = source["branchPrefix"];
	    }
	}

}

export namespace worktree {
	
	export class Worktree {
	    path: string;
	    branch: string;
	    main: boolean;
	
	    static createFrom(source: any = {}) {
	        return new Worktree(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.branch = source["branch"];
	        this.main = source["main"];
	    }
	}

}

