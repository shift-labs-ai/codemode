export { AuthError, type AuthErrorCode } from "./auth/errors.js";
export {
  acquireOAuth2ClientToken,
  acquireOAuth2JwtToken,
  acquireOAuth2PasswordToken,
  buildOAuth2AuthorizationUrl,
  exchangeOAuth2Code,
  refreshOAuth2Token,
} from "./auth/oauth2.js";
export { decodeOAuthTokens, requestOAuth2Token } from "./auth/token.js";
export type {
  OAuth2Definition,
  OAuth2TokenEndpoint,
  OAuthApplication,
  OAuthAuthorizationOptions,
  OAuthCodeOptions,
  OAuthEvent,
  OAuthJwtIdentity,
  OAuthOperation,
  OAuthResourceOwner,
  OAuthRuntimeOptions,
} from "./auth/types.js";
export {
  BINARY_FORMATS,
  type BinaryArtifact,
  type BinaryDeclaration,
  type BinaryDeclarations,
  type BinaryFormat,
  type BinarySummary,
  binaryPlatform,
  packageBinaries,
  parseBinaries,
} from "./binaries/declaration.js";
export {
  type BinaryCallOptions,
  BinaryError,
  type BinaryErrorCode,
  BinaryManager,
  type BinaryManagerOptions,
  type BinaryStatus,
  PluginBinaries,
  type PluginBinary,
} from "./binaries/manager.js";
export {
  addConnection,
  findConfigDir,
  getConnection,
  loadConfig,
  removeConnection,
  saveConfig,
  updateConnectionConfig,
  userConfigDir,
} from "./config/loader.js";
export {
  isProjectTrusted,
  setProjectTrusted,
  trustedProjects,
} from "./config/trust.js";
export type { CodemodeConfig } from "./config/types.js";
export { DEFAULT_CONFIG } from "./config/types.js";
export { FileConnectionProvider } from "./connections/file.js";
export { MemoryConnectionProvider } from "./connections/memory.js";
export type {
  ConnectionHandle,
  ConnectionPatch,
  ConnectionProvider,
  ConnectionRequest,
  ConnectionUpdate,
  ConnectionUpdater,
} from "./connections/types.js";
export type {
  ActionInvocation,
  EngineHooks,
  EngineOptions,
  ExecuteResult,
} from "./core/engine.js";
export { ExecutionEngine } from "./core/engine.js";
export type {
  BuildAuthUrlOptions,
  ExchangeCodeOptions,
  OAuthTokens,
  PKCEPair,
  RunOAuthOptions,
} from "./core/oauth.js";
export {
  buildAuthUrl,
  exchangeAuthCode,
  generatePKCE,
  OAUTH_CALLBACK_PORT,
  OAUTH_CALLBACK_URI,
  oauthCallback,
  runOAuth,
} from "./core/oauth.js";
export { awsEndpoint, awsRegion, parseAwsXml } from "./credentials/aws.js";
export type { AwsCredentialSpec } from "./credentials/aws-plugin.js";
export {
  awsCredential,
  awsFailed,
  awsJson,
  awsList,
  awsQuery,
  awsTarget,
} from "./credentials/aws-plugin.js";
export { brokerFor } from "./credentials/broker.js";
export type {
  DownloadCheck,
  Downloaded,
  DownloadSource,
  DownloadTo,
} from "./credentials/download.js";
export { rangedDownload } from "./credentials/download.js";
export {
  downloadResource,
  type PresignedRequestOptions,
  presignedRequest,
} from "./credentials/http.js";
export type {
  CredentialCall,
  EmptyAnswer,
  ErrorEnvelope,
  StaticCredentialSpec,
} from "./credentials/plugin.js";
export {
  answerFailed,
  configBase,
  configChoice,
  configFlag,
  cookieSessionSchema,
  credentialJson,
  credentialOk,
  credentialRequest,
  credentialSocketUrl,
  errorIdentifier,
  failureMessage,
  grantSchema,
  graphqlFailed,
  hostLabel,
  jsonAnswer,
  jsonOrAcknowledged,
  multipartBody,
  pathSegment,
  pathSegments,
  pathWithin,
  refuseUnderHost,
  requestFailed,
  responseFailed,
  slashEncodedSegment,
  staticCredential,
} from "./credentials/plugin.js";
export {
  AwsAccessKeySchema,
  AwsSessionSchema,
  CookieSessionSchema,
  CredentialRegistry,
  OAuthGrantSchema,
  OAuthTokensSchema,
  StoredCookieSchema,
  staticSecretSchema,
  validateCredential,
} from "./credentials/registry.js";
export {
  keyedProviders,
  namedProvider,
  providerKeyField,
  type RoutedProvider,
  routerConnectionFields,
  routerCredential,
} from "./credentials/router.js";
export type {
  AuthenticatedRequest,
  CredentialBroker,
  CredentialBrokerCall,
  CredentialTransportOptions,
  SocketRequest,
} from "./credentials/transport.js";
export { CredentialTransport } from "./credentials/transport.js";
export type {
  AwsAccessKey,
  AwsRole,
  AwsScope,
  AwsSession,
  CookieLogin,
  CookieRejection,
  CookieSession,
  CredentialAuthentication,
  CredentialBinding,
  CredentialDeclaration,
  CredentialMethod,
  CredentialProbe,
  CredentialProbeResult,
  CredentialSelection,
  CredentialTarget,
  CredentialType,
  HttpMethod,
  LocalSecretPart,
  LocalSecretSource,
  OAuthGrant,
  SecretPlacement,
  StoredCookie,
} from "./credentials/types.js";
export {
  type LintedPlugin,
  type LintFinding,
  type LintLevel,
  type LintOptions,
  type LintReport,
  lintPackage,
} from "./lint/lint.js";
export {
  actionNames,
  discoverMcpOAuth,
  FileMcpStore,
  FileMcpToolCache,
  INHERITED_ENVIRONMENT,
  isMcpServerError,
  loadsTool,
  MCP_GRANT_FIELD,
  MCP_OAUTH_FIELD,
  type McpClientMetadataDocuments,
  type McpCredentials,
  type McpEvent,
  type McpLoadOptions,
  type McpLoadResult,
  McpManager,
  type McpManagerOptions,
  type McpOAuthSetup,
  type McpProblem,
  type McpRefreshResult,
  type McpResolvedServer,
  type McpScope,
  type McpServer,
  type McpServerEntry,
  McpServerError,
  type McpServerErrorCode,
  type McpServerInfo,
  type McpServerSnapshot,
  type McpServerStatus,
  type McpSessionState,
  type McpSignInOverHttp,
  type McpSource,
  type McpStore,
  type McpToolCache,
  type McpTransportFactory,
  type McpTransportRequest,
  MemoryMcpStore,
  MemoryMcpToolCache,
  mcpOAuthConnection,
  mcpOwner,
  pluginNameOf,
  usesOAuth,
} from "./mcp/index.js";
export {
  connectionNetwork,
  DEFAULT_NETWORK,
  type DialOptions,
  internet,
  type Network,
  NetworkRefused,
  networkFetch,
  networkOf,
} from "./network/network.js";
export {
  isPackageError,
  PackageError,
  type PackageErrorCode,
} from "./packages/errors.js";
export {
  type AvailableUpdate,
  bundledPluginNames,
  type CallOptions,
  type ConfiguredPackage,
  type InstallScope,
  type LoadResult,
  type MissingAction,
  type PackageAction,
  type PackageEvent,
  PackageManager,
  type PackageManagerName,
  type PackageManagerOptions,
  type PackageProblem,
  type PackageReport,
  type PackageRoots,
  type PackageUpdate,
  type PluginReport,
  type ScopeOptions,
  type SearchResult,
  type StagedPackage,
} from "./packages/manager.js";
export {
  HOST_MODULE_SPECIFIERS,
  HOST_MODULES,
  type PackageManifest,
  pluginEntryPoint,
  readPackageManifest,
  type UnsatisfiedPeer,
} from "./packages/manifest.js";
export {
  type CommandOptions,
  type CommandResult,
  type CommandRunner,
  nodeCommandRunner,
} from "./packages/runner.js";
export {
  type GitSource,
  isExactVersion,
  type LocalSource,
  type NpmSource,
  type ParsedSource,
  packageIdentity,
  parseSource,
  resolveLocalPath,
} from "./packages/source.js";
export {
  entrySource,
  FilePackageStore,
  MemoryPackageStore,
  type PackageEntry,
  type PackageScope,
  type PackageStore,
} from "./packages/store.js";
export type {
  ActionDefinition,
  CodemodePluginAPI,
  PluginFunction,
} from "./plugin/api.js";
export {
  createPluginAPI,
  isPluginFunction,
  resolvePluginExport,
} from "./plugin/api.js";
export {
  discoverPlugins,
  enabledBuiltins,
  loadAllPlugins,
  loadPluginFromPath,
  loadPluginsFromConfig,
} from "./plugin/loader.js";
export { PluginRegistry, registry } from "./plugin/registry.js";
export { connectionFields } from "./plugin/schema.js";
export type {
  ActionAccess,
  ActionContext,
  ActionDef,
  ActionHints,
  ConnectionConfig,
  ConnectionSchema,
  ConnectionSchemaField,
  DispatchedContext,
  InputField,
  InputOf,
  InputSchema,
  LegacyConnectionSchema,
  OAuthConfig,
  PluginDef,
  PluginSourceInfo,
} from "./plugin/types.js";
export type { CodemodeExecuteOptions, CodemodeOptions } from "./sdk.js";
export { Codemode } from "./sdk.js";
export type {
  ProgramResult,
  RunProgramOptions,
  RunShellOptions,
  ShellErrorCode,
  ShellProgram,
  ShellResult,
  ShellRunActionOptions,
  SpawnCall,
  SpawnCommand,
  SpawnHook,
} from "./utils/cli.js";
export {
  commandExists,
  commandPath,
  isShellError,
  killProcessTree,
  MAX_TIMEOUT_MS,
  packageVersion,
  pathExists,
  runBinary,
  runProgram,
  runShell,
  ShellError,
  shellConnectionSchema,
  shellRunAction,
} from "./utils/cli.js";
export type { ActionOutput, OutputListener } from "./utils/follow.js";
export {
  IMAGE_EXTENSIONS,
  type ImageFacts,
  imageBase64,
  imageDataUrl,
  imageFacts,
  isDataUrl,
  type LocalImage,
  readDataUrl,
  readLocalImage,
} from "./utils/image.js";
export { readLocalFile } from "./utils/local-file.js";
export {
  ACTION_MEMORY_BYTES,
  OutputFileWriter,
  writeOutputFile,
} from "./utils/output-files.js";
export {
  type CutOptions,
  type CutText,
  cutText,
  MIN_OUTPUT_LIMIT,
  OUTPUT_LIMIT,
  type OutputLimit,
  type OutputLimitSetting,
} from "./utils/output-limit.js";
