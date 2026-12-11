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

// Components (each one's props: `ComponentProps<typeof SignInForm>`)
export { BridgeBootstrap } from './components/BridgeBootstrap.js';
export { BridgeAuthRoutes } from './components/auth/BridgeAuthRoutes.js';
export { SignInForm } from './components/auth/SignInForm.js';
export { SignUpForm } from './components/auth/SignUpForm.js';
export { VerifyEmail } from './components/auth/VerifyEmail.js';
export { RecheckDialog } from './components/auth/RecheckDialog.js';
export { MagicLinkLanding } from './components/auth/MagicLinkLanding.js';
export { PasskeySetupLanding } from './components/auth/PasskeySetupLanding.js';
export { PasskeyOffer } from './components/auth/PasskeyOffer.js';
export { PasskeyManager } from './components/auth/PasskeyManager.js';
export { SecuritySettings } from './components/auth/SecuritySettings.js';
export { ChangePassword } from './components/auth/ChangePassword.js';
export { EmailCodeScreen } from './components/auth/EmailCodeScreen.js';
export { CheckYourEmail } from './components/auth/CheckYourEmail.js';
export { CodeInput } from './components/shared/CodeInput.js';
export { QrCode } from './components/shared/QrCode.js';
export { RecoveryCodes } from './components/shared/RecoveryCodes.js';
export { ConnectedTools } from './components/auth/ConnectedTools.js';
export { DeviceApproval } from './components/auth/DeviceApproval.js';
export { DeviceSignIn } from './components/auth/DeviceSignIn.js';
export { Approvals } from './components/auth/Approvals.js';
export { approvalRows, withAnswer } from './components/auth/approval-rows.js';
export type { ApprovalRow, ApprovalStatus, ListedApproval } from './components/auth/approval-rows.js';
export { DeleteAccount } from './components/auth/DeleteAccount.js';
export { toolRows, type ListedSession, type ToolRow } from './components/auth/connected-tools.js';
export { ForgotPassword } from './components/auth/ForgotPassword.js';
export { SetPassword } from './components/auth/SetPassword.js';
export { InviteLanding } from './components/auth/InviteLanding.js';
export { WorkspaceChooser } from './components/auth/WorkspaceChooser.js';
export { SocialButtons } from './components/auth/SocialButtons.js';
export { SecondStepForm } from './components/auth/SecondStepForm.js';
export { HandoffSignIn } from './components/auth/HandoffSignIn.js';
export { HostedSignIn } from './components/auth/HostedSignIn.js';
export { HostedCallback } from './components/auth/HostedCallback.js';
export { SignOutButton } from './components/auth/SignOutButton.js';
export { ProfileName } from './components/auth/ProfileName.js';
export { ProfileMenu } from './components/profile/ProfileMenu.js';
export { MyProfile } from './components/profile/MyProfile.js';
export { EmailSettings } from './components/profile/EmailSettings.js';
export { ProfileSecuritySettings } from './components/profile/SecuritySettings.js';
export { EmailChangeLanding } from './components/auth/EmailChangeLanding.js';
export { FeatureFlag } from './components/flags/FeatureFlag.js';
export type { FeatureFlagOffInfo } from './components/flags/FeatureFlag.js';
export { UpgradeDialog } from './components/billing/UpgradeDialog.js';
export { UpgradeDialog as BridgeUpgradeDialog } from './components/billing/UpgradeDialog.js';
export { LiveStatusBadge } from './components/live/LiveStatusBadge.js';
export { TeamPanel } from './components/team/TeamPanel.js';
export { MemberList } from './components/team/MemberList.js';
export { InviteList } from './components/team/InviteList.js';
export { InviteDialog } from './components/team/InviteDialog.js';
export { EditMemberDialog } from './components/team/EditMemberDialog.js';
export { ConfirmDialog } from './components/team/ConfirmDialog.js';
export { WorkspaceForm } from './components/team/WorkspaceForm.js';
export { TermsNotice } from './components/shared/TermsNotice.js';
export { PhoneInput } from './components/shared/PhoneInput.js';
/** The password strength meter on its own (TBP-1086): use it in an app's own form, or leave it out. */
export { PasswordStrength } from './components/shared/PasswordStrength.js';
export { ProfileForm } from './components/team/ProfileForm.js';
export { ActivityList } from './components/team/ActivityList.js';
export { activitySearch, activityWhen } from './components/team/activity.js';
export { personWord, roleWord, whatOf, whoOf, type WordsEvent, type WordsLookup } from './components/team/activity-words.js';
export { BridgeBillingRoutes } from './components/billing/BridgeBillingRoutes.js';
export { PlanPicker } from './components/billing/PlanPicker.js';
export { BillingPortalButton } from './components/billing/BillingPortalButton.js';
export { SubscriptionStatus } from './components/billing/SubscriptionStatus.js';
export { CurrentPlan } from './components/billing/CurrentPlan.js';
export { CurrentUsage } from './components/billing/CurrentUsage.js';
export { NextInvoice } from './components/billing/NextInvoice.js';
export { BillingNotice } from './components/billing/BillingNotice.js';
export { BillingNotice as BridgeBillingNotice } from './components/billing/BillingNotice.js';
export { QuotaBanner } from './components/billing/QuotaBanner.js';
export { QuotaBanner as BridgeQuotaBanner } from './components/billing/QuotaBanner.js';
export { QuotaGate } from './components/billing/QuotaGate.js';
export { Entitled } from './components/billing/Entitled.js';
export { CheckoutNotice } from './components/billing/CheckoutNotice.js';
export { AddCardButton } from './components/billing/AddCardButton.js';
export { BillingDetails } from './components/billing/BillingDetails.js';
export { Invoices } from './components/billing/Invoices.js';
export { Addons } from './components/billing/Addons.js';
export { addons } from './core/addons.js';
export type { Addon, WorkspaceAddon } from './core/addons.js';
export { InvoicePrint } from './components/billing/InvoicePrint.js';
// The shapes of the billing sections are auth-core's, under auth-core's names (BillingDetails, the data, is imported from auth-core: here it names the component).
export type { Invoice, InvoiceLine, InvoiceStatus, PaysBy } from './core/invoices.js';
