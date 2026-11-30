// The super admin dashboard's API: /api/admin/... (website only, super admins
// only). Mounted with its own line in src/routes/index.js; the guard below
// applies to this router's paths only.
//
// Signing in uses the dashboard's own session (src/utils/adminToken.js), so
// it never signs a super admin's phone out.
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { adminLoginLimiter } = require('../middleware/rateLimiter');
const { requireSuperAdmin } = require('../middleware/requireSuperAdmin');
const { validate, validateUpload } = require('../middleware/validate');
const { asyncHandler: a } = require('../utils/asyncHandler');
const rules = require('../validators/admin');
const auth = require('../controllers/adminAuthController');
const { overview } = require('../controllers/adminOverviewController');
const reports = require('../controllers/adminReportsController');
const feeds = require('../controllers/adminFeedsController');
const chats = require('../controllers/adminChatsController');
const members = require('../controllers/adminMembersController');
const groups = require('../controllers/adminGroupsController');
const roles = require('../controllers/adminRolesController');
const settings = require('../controllers/adminSettingsController');
const audit = require('../controllers/adminAuditController');
const sparks = require('../controllers/adminSparksController');
const extras = require('../controllers/adminExtrasController');
const quests = require('../controllers/adminQuestsController');
const pay = require('../controllers/adminPaymentsController');
const { upload } = require('../middleware/upload');

const router = express.Router();

// Signing in (no admin token yet). Same attempt limit as the app's login.
router.post('/auth/login', adminLoginLimiter, validate(rules.login), a(auth.login));
router.post('/auth/exchange', requireAuth, a(auth.exchange));

// An invited person answers their invitation with their APP session (they
// aren't an admin yet, so this sits before the super admin guard).
router.get('/invitations/mine', requireAuth, a(roles.myInvitations));
router.post('/invitations/:invitationId/accept', requireAuth, validate(rules.invitationId), a(roles.acceptMine));
router.post('/invitations/:invitationId/decline', requireAuth, validate(rules.invitationId), a(roles.declineMine));

// Everything else: a super admin with a dashboard session.
router.use(a(requireSuperAdmin));
router.get('/auth/me', a(auth.me));
router.post('/auth/logout', a(auth.logout));
router.get('/overview', validate(rules.overview), a(overview));
router.get('/overview/export', validate(rules.overview), a(extras.exportOverview));

// Top bar: search and the bell
router.get('/search', validate(rules.search), a(extras.search));
router.get('/alerts', a(extras.alerts));

// Moderation
router.get('/reports/stats', a(reports.stats));
router.get('/reports/triage', a(extras.triage));
router.get('/reports/export', validate(rules.listReports), a(extras.exportReports));
router.get('/reports', validate(rules.listReports), a(reports.list));
router.get('/reports/:reportId', validate(rules.reportId), a(reports.detail));
router.post('/reports/:reportId/assign', validate(rules.assignReport), a(reports.assign));
router.post('/reports/:reportId/decision', validate(rules.decideReport), a(reports.decide));

// Feeds
router.get('/feeds/stats', validate(rules.feedStats), a(feeds.feedStats));
router.get('/feeds/posts/export', validate(rules.listPosts), a(extras.exportPosts));
router.post('/feeds/posts', validate(rules.createPost), a(extras.createPost));
router.get('/feeds/posts', validate(rules.listPosts), a(feeds.listPosts));
router.get('/feeds/posts/:postId', validate(rules.postId), a(feeds.getPost));
router.post('/feeds/posts/:postId/remove', validate(rules.removePost), a(feeds.removePost));
router.post('/feeds/posts/:postId/restore', validate(rules.restorePost), a(feeds.restorePost));

// Chats
router.get('/chats/stats', validate(rules.chatStats), a(chats.chatStats));
router.get('/chats/conversations', validate(rules.listConversations), a(chats.listConversations));
router.get('/chats/conversations/:conversationId/messages', validate(rules.conversationMessages), a(chats.listMessages));
router.post('/chats/messages/:messageId/delete', validate(rules.deleteMessage), a(chats.deleteMessage));
router.post('/chats/conversations/:conversationId/slow-mode', validate(rules.slowMode), a(chats.slowMode));
router.post('/chats/conversations/:conversationId/members/:userId/mute', validate(rules.memberMute), a(chats.muteMember));
router.post('/chats/conversations/:conversationId/members/:userId/unmute', validate(rules.memberUnmute), a(chats.unmuteMember));
router.post('/chats/conversations/:conversationId/members/:userId/remove', validate(rules.memberRemove), a(chats.removeMember));
router.post('/chats/conversations/:conversationId/members/:userId/ban', validate(rules.memberRemove), a(chats.banMember));

// Members (community-wide restrictions; group-only ones are in Chats / Groups)
router.get('/members/stats', validate(rules.memberStats), a(members.memberStats));
router.get('/members/export', validate(rules.listMembers), a(extras.exportMembers));
router.get('/members', validate(rules.listMembers), a(members.listMembers));
router.get('/members/:userId', validate(rules.memberId), a(members.memberDetail));
router.post('/members/:userId/mute', validate(rules.communityMute), a(members.mute));
router.post('/members/:userId/unmute', validate(rules.memberLift), a(members.unmute));
router.post('/members/:userId/suspend', validate(rules.memberSuspend), a(members.suspend));
router.post('/members/:userId/unsuspend', validate(rules.memberLift), a(members.unsuspend));

// Groups
router.get('/groups/stats', validate(rules.groupStats), a(groups.groupStats));
router.get('/groups/export', validate(rules.listGroups), a(extras.exportGroups));
router.post('/groups', validate(rules.createGroup), a(extras.createGroup));
router.post('/groups/:groupId/contact-owner', validate(rules.contactOwner), a(extras.contactOwner));
router.get('/groups', validate(rules.listGroups), a(groups.listGroups));
router.get('/groups/:groupId', validate(rules.groupId), a(groups.groupDetail));
router.patch('/groups/:groupId/settings', validate(rules.groupSettings), a(groups.updateSettings));
router.post('/groups/:groupId/requests/:requestId/:decision', validate(rules.groupRequest), a(groups.decideRequest));
router.post('/groups/:groupId/archive', validate(rules.groupArchive), a(groups.archive));
router.post('/groups/:groupId/restore', validate(rules.groupArchive), a(groups.restore));

// Sparks (read-only; the module's sparks_sparks, never DMs)
router.get('/sparks/stats', validate(rules.sparkStats), a(sparks.sparkStats));
router.get('/sparks', validate(rules.listSparks), a(sparks.listSparks));
router.get('/sparks/:sparkId', validate(rules.sparkId), a(sparks.sparkDetail));

// Roles & permissions
router.get('/roles', a(roles.overview));
router.post('/roles/invitations', validate(rules.invite), a(roles.invite));
router.post('/roles/invitations/:invitationId/resend', validate(rules.invitationId), a(roles.resend));
router.post('/roles/invitations/:invitationId/revoke', validate(rules.revokeInvitation), a(roles.revokeInvitation));
router.post('/roles/admins/:userId/revoke', validate(rules.revokeAdmin), a(roles.revokeAdmin));
router.post('/roles/review', validate(rules.review), a(roles.review));

// Settings
router.get('/settings', a(settings.getSettings));
router.patch('/settings', validate(rules.settings), a(settings.updateSettings));

// Audit log (export before /:eventId)
router.get('/audit/stats', a(audit.auditStats));
router.get('/audit/export', validate(rules.audit), a(audit.exportAudit));
router.get('/audit', validate(rules.audit), a(audit.listAudit));
router.get('/audit/:eventId', validate(rules.auditId), a(audit.auditDetail));

// Quests & Events (static paths before /quests/:questId)
router.get('/quests/stats', validate(rules.questStats), a(quests.questStats));
router.get('/quests', validate(rules.listAdminQuests), a(quests.listAdminQuests));
router.post('/quests/cover', upload.single('cover'), validateUpload(), a(quests.uploadCover));
router.post('/quests', validate(rules.questBody), a(quests.createQuest));
router.get('/quests/:questId/ticket-types', validate(rules.questId), a(pay.listTypes));
router.post('/quests/:questId/ticket-types', validate(rules.questId, rules.ticketTypeBody), a(pay.createType));
router.get('/quests/:questId/checkins', validate(rules.questId), a(pay.checkinSummary));
router.get('/quests/:questId', validate(rules.questId), a(quests.questDetail));
router.patch('/quests/:questId', validate(rules.questId, rules.questBody), a(quests.updateQuest));
router.post('/quests/:questId/publish', validate(rules.questId), a(quests.publishQuest));
router.post('/quests/:questId/unpublish', validate(rules.questId), a(quests.unpublishQuest));
router.post('/quests/:questId/duplicate', validate(rules.questId), a(quests.duplicateQuest));
router.post('/quests/:questId/cancel', validate(rules.cancelQuest), a(quests.cancelQuest));
router.delete('/quests/:questId', validate(rules.cancelQuest), a(quests.deleteQuest));
router.get('/geocode', validate(rules.geocode), a(quests.geocode));

// Tickets & Payments
router.patch('/ticket-types/:ticketTypeId', validate(rules.ticketTypeId, rules.ticketTypeBody), a(pay.updateType));
router.get('/payments/stats', validate(rules.paymentStats), a(pay.paymentStats));
router.get('/orders', validate(rules.listOrders), a(pay.listOrders));
router.get('/orders/:orderId', validate(rules.orderId), a(pay.orderDetail));
router.post('/orders/:orderId/refund', validate(rules.refundOrder), a(pay.refund));
router.post('/checkin', validate(rules.checkin), a(pay.checkin));

// Money: the ledger, regions (paid quests), two-person approvals (payment brief 6.1, 6.4, 6.6).
const money = require('../controllers/adminLedgerController');
const moneyRules = require('../validators/ledger');
router.get('/ledger/transactions', validate(moneyRules.list), a(money.transactions));
router.get('/ledger/balances', validate(moneyRules.list), a(money.balances));
router.get('/ledger/check', a(money.check));
router.get('/ledger/export', validate(moneyRules.list), a(money.exportCsv));
router.post('/ledger/transactions/:txId/reverse', validate(moneyRules.reverse), a(money.reverseTx));
router.get('/regions', a(money.regions));
router.post('/regions/requests', validate(moneyRules.regionRequest), a(money.requestRegions));
router.get('/approvals', validate(moneyRules.list), a(money.listApprovals));
router.post('/approvals/:requestId/approve', validate(moneyRules.approve), a(money.approve));
router.post('/approvals/:requestId/reject', validate(moneyRules.reject), a(money.reject));
router.post('/approvals/:requestId/withdraw', validate(moneyRules.requestId), a(money.withdrawApproval));

// After the event: attendance (no-shows) and results (winners).
const eventsAdmin = require('../controllers/adminEventsController');
const eventRules = require('../validators/events');
router.get('/quests/:questId/attendance', validate(eventRules.questId), a(eventsAdmin.attendance));
router.get('/quests/:questId/results', validate(eventRules.questId), a(eventsAdmin.getResults));
router.put('/quests/:questId/results', validate(eventRules.saveResults), a(eventsAdmin.saveResults));
router.post('/quests/:questId/results/publish', validate(eventRules.questId), a(eventsAdmin.publishResults));

// Finance approvers (the second person for money changes). Super admins manage them.
const finance = require('../controllers/adminFinanceController');
const financeRules = require('../validators/finance');
router.get('/auth/role', a(finance.myRole));
router.get('/finance-approvers', a(finance.list));
router.post('/finance-approvers', validate(financeRules.add), a(finance.add));
router.delete('/finance-approvers/:userId', validate(financeRules.remove), a(finance.remove));

// Money settings (finance's "Assumptions"): versions, changed through approvals.
const moneySettings = require('../controllers/adminPaymentSettingsController');
router.get('/payment-settings', a(moneySettings.getSettings));
router.post('/payment-settings/requests', a(moneySettings.requestSettings));

// CosCoin price table (finance's "Price Table"): versions, changed through approvals.
const prices = require('../controllers/adminPriceTableController');
router.get('/price-table', a(prices.getTable));
router.post('/price-table/requests', a(prices.requestTable));

// What CosCoin can buy: versions, changed through approvals.
const catalog = require('../controllers/costcoinSpendController');
router.get('/item-catalog', a(catalog.adminCatalog));
router.post('/item-catalog/requests', a(catalog.adminRequestCatalog));

// Card disputes (chargebacks).
const disputesAdmin = require('../controllers/adminDisputesController');
router.get('/disputes', a(disputesAdmin.list));
router.post('/disputes/:id/unfreeze', a(disputesAdmin.unfreeze));

// The daily check against Stripe's records.
const stripeCheck = require('../controllers/adminStripeCheckController');
router.get('/ledger/stripe-check', a(stripeCheck.recent));
router.post('/ledger/stripe-check/run', a(stripeCheck.runDay));

// CosCoin wallets: flagged and frozen, freeze / unfreeze (fraud).
const walletsAdmin = require('../controllers/adminWalletsController');
router.get('/wallets', a(walletsAdmin.list));
router.post('/wallets/freeze', a(walletsAdmin.freeze));
router.post('/wallets/unfreeze', a(walletsAdmin.unfreeze));
router.post('/wallets/adjustments', a(require('../controllers/adjustController').requestAdjustment));
// Prizes and payouts (PrizeClaim).
const prizesAdmin = require('../controllers/adminPrizesController');
router.get('/prizes', a(prizesAdmin.list));
router.get('/prizes/export', a(prizesAdmin.exportCsv));
router.get('/prizes/tax-totals', a(prizesAdmin.taxTotals));
// Points and the ranking.
const rankingAdmin = require('../controllers/rankingController');
router.put('/quests/:questId/scores', a(rankingAdmin.adminScores));
router.get('/quests/:questId/ranking', a(rankingAdmin.getRanking));
router.post('/quests/:questId/ranking/draft', a(rankingAdmin.draft));
router.post('/prizes/:prizeId/verify', a(prizesAdmin.verify));
router.post('/prizes/:prizeId/reject', a(prizesAdmin.reject));
router.post('/prizes/:prizeId/payout-request', a(prizesAdmin.payoutRequest));
router.post('/prizes/:prizeId/paid', a(prizesAdmin.paid));
router.post('/prizes/:prizeId/reveal', a(prizesAdmin.reveal));
// Automatic payouts (Trolley).
const payoutsAdmin = require('../controllers/adminPayoutsController');
router.get('/payouts/overview', a(payoutsAdmin.overview));
router.post('/payouts/run', a(payoutsAdmin.run));
router.post('/payouts/topups', a(payoutsAdmin.topUp));

// Official contest rules: versions, published through approvals.
const rulesAdmin = require('../controllers/rulesController');
router.get('/rules', a(rulesAdmin.admin));
router.post('/rules/requests', a(rulesAdmin.requestPublish));

module.exports = router;
