// One namespace per module, so the mini program can take the whole package as one bundle.
// A player that bundles from source imports the modules it needs by path.
export * as platform from "./platform";
export * as errors from "./errors";
export * as backend from "./backend";
export * as mapConfig from "./map-config";
export * as activityState from "./activities/state";
export * as activityKinds from "./activities/kinds";
export * as activityDiscovery from "./activities/discovery";
export * as danmakuKind from "./danmaku/kind";
export * as danmakuPolicy from "./danmaku/policy";
export * as shopKind from "./shop/kind";
export * as forestKind from "./forest/kind";
export * as forestConfig from "./forest/config";
export * as forestState from "./forest/state";
export * as forestLocation from "./forest/location";
export * as forestParticipant from "./forest/participant";
export * as forestVisits from "./forest/visits";
export * as forestApi from "./forest/api";
