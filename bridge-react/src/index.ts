/**
 * @nebulr-group/bridge-react
 *
 * The Bridge for React: sign-in in your own pages, workspaces, flags and route guards, plans and checkout, the team
 * panel and Live updates, on one setting, the issuer. The default look is in `@nebulr-group/bridge-react/styles`.
 * Built from bridge-svelte 1.0 (same names, same markup and classes).
 */

// Setting up
export type { BridgeConfig, BridgeMessages, FlagRequirement, ResolvedConfig, RouteRule } from './core/config.js';
export { bridgeClient, bridgeConfig, getBridge, getConfig } from './core/client.js';
export { AUTH_PAGES, BILLING_PAGES } from './core/routes.js';
export type { AuthPage, BillingPage } from './core/routes.js';
export { decide, findRule, flagsAllow } from './core/guard.js';
export type { GuardDecision, GuardInput } from './core/guard.js';
export type { BridgeLocation, BridgeNavigate } from './core/router.js';

// State
export { billing, flags, flagsStatus, liveStatus, me, plans, resource, session, signedIn, usage, user, workspace, workspaces } from './core/stores.js';
export type { Resource, ResourceStore } from './core/stores.js';
export type { Readable } from './core/store.js';
export { entitlements } from './core/entitlements.js';
export type { EntitlementsState } from './core/entitlements.js';
export { billingGate, billingLocked } from './core/billing-gate.js';
export type { Quota, QuotaHandle, QuotaLevel, QuotaState } from './core/quota.js';
export { useBridge, useFlag, useMe, useQuota, useSession, useSignedIn, useStore, useUser, useWorkspace, useWorkspaces } from './react/hooks.js';

// Flags
export { canManageBilling, canManageTeam, flag, flagReason, requireFlag } from './core/flags.js';

// Signing out
export { logout } from './core/logout.js';
export type { LogoutOptions, LogoutResult } from '@nebulr-group/bridge-auth-core';

// Calling your API
export { bridgeFetch } from './core/fetch.js';
export { closeUpgrade, onBridgeQuotaExceeded, openUpgrade, parseQuotaRefusal, readPaymentRequired, upgradeRequest } from './core/upgrade.js';
export type { BridgeQuotaRefusal, UpgradeDialogProps, UpgradeRequest } from './core/upgrade.js';

// Confirming it is you
export { cancelRecheck, confirmItIsYou, recheckRequest, withRecheck } from './core/recheck.js';
export type { RecheckRequest } from './core/recheck.js';

// What one sign-in screen hands to the next, for sign-in pages of your own
export { carryEmail, takeCarriedEmail } from './core/carry.js';

// Hand-off mode
export { handoffSignIn, readHandoff, returnToProgram } from './core/handoff.js';
export type { HandoffState } from './core/handoff.js';

// Copy
export { errorMessage, setUserLocale, translator } from './core/i18n.js';
export { PROFILE_LANGUAGES, providerName } from './core/profile.js';
export type { MenuHref } from './core/profile-menu.js';
export type { BridgeMessageKey, BridgeTranslator } from './core/i18n.js';
export type { PluginMessageKey } from './core/messages.js';

// The few auth-core names app code needs to use this package
export { BridgeError, codeRefusal, emailConfirmationOf, isBridgeError, isPasswordExpired, managedByProvider, needsRecheck, STANDARD_FLAGS, USER_LANGUAGES } from '@nebulr-group/bridge-auth-core';
export { encodeQr, qrPath } from './core/qr.js';
export type { QrCode as QrMatrix, QrLevel } from './core/qr.js';
export type { BillingGateState, Bridge, BridgeErrorKind, EmailCodeStep, Me, MyLogin, PendingEmailChange, ProfileField, QuotaSnapshot, RecheckMethod, SecondStepMethod, SecurityStatus, SessionState, SessionUser, SessionWorkspace, UserLanguage } from '@nebulr-group/bridge-auth-core';

// Components
export { BridgeBootstrap } from './components/BridgeBootstrap.js';
export type { BridgeBootstrapProps } from './components/BridgeBootstrap.js';
export { RecheckDialog } from './components/auth/RecheckDialog.js';
export { FeatureFlag } from './components/flags/FeatureFlag.js';
export type { FeatureFlagOffInfo, FeatureFlagProps } from './components/flags/FeatureFlag.js';
export { UpgradeDialog } from './components/billing/UpgradeDialog.js';
export { UpgradeDialog as BridgeUpgradeDialog } from './components/billing/UpgradeDialog.js';
