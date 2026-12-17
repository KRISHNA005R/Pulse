import { useStore } from '../store/store';
import { useUI, type SheetSpec } from '../store/ui';
import { Sheet } from './ui/Sheet';
import { ExpenseComposer } from './ExpenseComposer';
import { InsightDetailView, SafeBreakdown } from './money';
import { lazyNamed } from './Lazy';

// Each sheet's content loads when it's first opened (the add screen is ready from the start).
const InsuranceForm = lazyNamed(() => import('../screens/Insurance'), 'InsuranceForm');
const GroupPeople = lazyNamed(() => import('../screens/Plans'), 'GroupPeople');
const BhisiDraw = lazyNamed(() => import('./Bhisi'), 'BhisiDraw');
const BhisiForm = lazyNamed(() => import('./Bhisi'), 'BhisiForm');
const BhisiJoin = lazyNamed(() => import('./Bhisi'), 'BhisiJoin');
const BhisiPay = lazyNamed(() => import('./Bhisi'), 'BhisiPay');
const BhisiWatch = lazyNamed(() => import('./Bhisi'), 'BhisiWatch');
const DrawReplaySheet = lazyNamed(() => import('./Bhisi'), 'DrawReplaySheet');
const GullakForm = lazyNamed(() => import('./Gullak'), 'GullakForm');
const InstallPrompt = lazyNamed(() => import('./InstallPrompt'), 'InstallPrompt');
const InvestDebits = lazyNamed(() => import('../screens/You'), 'InvestDebits');
const InvestGrowth = lazyNamed(() => import('../screens/You'), 'InvestGrowth');
const ReceiptScanner = lazyNamed(() => import('./ReceiptScanner'), 'ReceiptScanner');
const TransactionDetail = lazyNamed(() => import('./TransactionDetail'), 'TransactionDetail');
const AffordView = lazyNamed(() => import('./Assistant'), 'AffordView');
const AIChat = lazyNamed(() => import('./Assistant'), 'AIChat');
const FriendInvite = lazyNamed(() => import('./Friends'), 'FriendInvite');
const FriendJoin = lazyNamed(() => import('./Friends'), 'FriendJoin');
const PersonMerge = lazyNamed(() => import('./Friends'), 'PersonMerge');
const HelloUsername = lazyNamed(() => import('./FriendsHub'), 'HelloUsername');
const InviteFriends = lazyNamed(() => import('./FriendsHub'), 'InviteFriends');
const UsernameSheet = lazyNamed(() => import('./FriendsHub'), 'UsernameSheet');
const MeetSheet = lazyNamed(() => import('./Meet'), 'MeetSheet');
const SplitEdit = lazyNamed(() => import('./SplitEdit'), 'SplitEdit');
const AuthNudge = lazyNamed(() => import('./Auth'), 'AuthNudge');
const MemberCardSheet = lazyNamed(() => import('./Auth'), 'MemberCardSheet');
const AccountForm = lazyNamed(() => import('./Forms'), 'AccountForm');
const CategoryForm = lazyNamed(() => import('./Forms'), 'CategoryForm');
const EraseForm = lazyNamed(() => import('./Forms'), 'EraseForm');
const InvestmentForm = lazyNamed(() => import('./Forms'), 'InvestmentForm');
const BudgetForm = lazyNamed(() => import('./Forms'), 'BudgetForm');
const CardForm = lazyNamed(() => import('./Forms'), 'CardForm');
const ContributeForm = lazyNamed(() => import('./Forms'), 'ContributeForm');
const WithdrawForm = lazyNamed(() => import('./Forms'), 'WithdrawForm');
const DebtForm = lazyNamed(() => import('./Forms'), 'DebtForm');
const DebtEarlyForm = lazyNamed(() => import('./Forms'), 'DebtEarlyForm');
const GroupForm = lazyNamed(() => import('./Forms'), 'GroupForm');
const IncomeForm = lazyNamed(() => import('./Forms'), 'IncomeForm');
const PlanForm = lazyNamed(() => import('./Forms'), 'PlanForm');
const SettleForm = lazyNamed(() => import('./Forms'), 'SettleForm');
const SubscriptionForm = lazyNamed(() => import('./Forms'), 'SubscriptionForm');
const RewindStory = lazyNamed(() => import('./Rewind'), 'RewindStory');
const WrappedStory = lazyNamed(() => import('./Wrapped'), 'WrappedStory');
const CommandBar = lazyNamed(() => import('./CommandBar'), 'CommandBar');
const MoneyRecap = lazyNamed(() => import('./MoneyRecap'), 'MoneyRecap');

function SheetFor({ spec, z }: { spec: SheetSpec; z: number }) {
  const ui = useUI();
  const { state } = useStore();
  const close = ui.closeSheet;
  switch (spec.type) {
    case 'composer':
      return (
        <Sheet title={spec.preset?.group ? `Add to ${state.groups.find((g) => g.id === spec.preset?.group)?.name}` : spec.preset?.replaceTx ? 'Split this expense' : 'Add money'} onClose={close} z={z} hideTitle={!spec.preset?.group && !spec.preset?.replaceTx}>
          <ExpenseComposer preset={spec.preset} onDone={close} />
        </Sheet>
      );
    case 'receipt':
      return (
        <Sheet title="Scan a receipt" onClose={close} z={z}>
          <ReceiptScanner onClose={close} />
        </Sheet>
      );
    case 'tx':
      return (
        <Sheet title="Transaction" onClose={close} z={z}>
          <TransactionDetail id={spec.id} onClose={close} askDelete={spec.askDelete} />
        </Sheet>
      );
    case 'afford':
      return (
        <Sheet title="Can I afford this?" onClose={close} z={z}>
          <AffordView initialAmount={spec.amount} initialWhat={spec.what} />
        </Sheet>
      );
    case 'safe':
      return (
        <Sheet title="How is this calculated?" onClose={close} size="sm" z={z}>
          <SafeBreakdown />
        </Sheet>
      );
    case 'insight':
      return (
        <Sheet title="One thing to know" onClose={close} size="sm" z={z}>
          <InsightDetailView insight={spec.insight} />
        </Sheet>
      );
    case 'plan-form':
      return (
        <Sheet title={spec.planId ? 'Edit plan' : 'New plan'} onClose={close} z={z}>
          <PlanForm planId={spec.planId} template={spec.template} onDone={close} />
        </Sheet>
      );
    case 'contribute':
      return (
        <Sheet title={`Add to ${state.plans.find((p) => p.id === spec.planId)?.name ?? 'plan'}`} onClose={close} size="sm" z={z}>
          <ContributeForm planId={spec.planId} onDone={close} />
        </Sheet>
      );
    case 'withdraw':
      return (
        <Sheet title={`Take from ${state.plans.find((p) => p.id === spec.planId)?.name ?? 'plan'}`} onClose={close} size="sm" z={z}>
          <WithdrawForm planId={spec.planId} onDone={close} />
        </Sheet>
      );
    case 'budget-form':
      return (
        <Sheet title={spec.budgetId ? 'Edit budget' : 'New budget'} onClose={close} size="sm" z={z}>
          <BudgetForm budgetId={spec.budgetId} category={spec.category} onDone={close} />
        </Sheet>
      );
    case 'sub-form':
      return (
        <Sheet title={spec.subId ? 'Recurring payment' : 'Add recurring payment'} onClose={close} size="sm" z={z}>
          <SubscriptionForm subId={spec.subId} preset={spec.preset} kind={spec.kind} onDone={close} />
        </Sheet>
      );
    case 'group-people':
      return (
        <Sheet title="Edit group" onClose={close} z={z}>
          <GroupPeople groupId={spec.groupId} onDone={close} />
        </Sheet>
      );
    case 'gullak-form':
      return (
        <Sheet title="New gullak" onClose={close} z={z}>
          <GullakForm onDone={close} />
        </Sheet>
      );
    case 'bhisi-form':
      return (
        <Sheet title="New bhisi" onClose={close} z={z}>
          <BhisiForm onDone={close} />
        </Sheet>
      );
    case 'bhisi-draw':
      return (
        <Sheet title="Lucky draw" onClose={close} z={z}>
          <BhisiDraw bhisiId={spec.bhisiId} onDone={close} />
        </Sheet>
      );
    case 'bhisi-watch':
      return (
        <Sheet title="The chit for this round" onClose={close} z={z}>
          <BhisiWatch bhisiId={spec.bhisiId} round={spec.round} onDone={close} />
        </Sheet>
      );
    case 'bhisi-join':
      return (
        <Sheet title="Bhisi invite" onClose={close} size="sm" z={z}>
          <BhisiJoin invite={spec.invite} onDone={close} />
        </Sheet>
      );
    case 'bhisi-pay':
      return (
        <Sheet title={spec.kind === 'pot' ? 'Send the pot' : 'Pay your share'} onClose={close} z={z}>
          <BhisiPay bhisiId={spec.bhisiId} round={spec.round} kind={spec.kind} onDone={close} />
        </Sheet>
      );
    case 'draw-replay':
      return (
        <Sheet title="Bhisi draw" onClose={close} z={z}>
          <DrawReplaySheet replay={spec.replay} onDone={close} />
        </Sheet>
      );
    case 'group-form':
      return (
        <Sheet title="New group" onClose={close} z={z}>
          <GroupForm onDone={close} />
        </Sheet>
      );
    case 'group-expense': {
      const g = state.groups.find((x) => x.id === spec.groupId);
      return (
        <Sheet title={g ? `Add to ${g.name}` : 'Split an expense'} onClose={close} z={z}>
          <ExpenseComposer preset={{ group: g?.id, people: g ? g.members.filter((m) => m !== 'me') : spec.personId ? [spec.personId] : [], plan: g?.plan, openPanel: g || spec.personId ? undefined : 'people' }} onDone={close} />
        </Sheet>
      );
    }
    case 'settle':
      return (
        <Sheet title="Settle up" onClose={close} size="sm" z={z}>
          <SettleForm personId={spec.personId} groupId={spec.groupId} onDone={close} />
        </Sheet>
      );
    case 'meet':
      return (
        <Sheet title="Meet" onClose={close} size="sm" z={z}>
          <MeetSheet token={spec.token} onDone={close} />
        </Sheet>
      );
    case 'hello-username':
      return (
        <Sheet title="Your username" onClose={close} size="sm" z={z}>
          <HelloUsername onDone={close} />
        </Sheet>
      );
    case 'invite-friends':
      return (
        <Sheet title={`Invite to ${spec.name}`} onClose={close} size="sm" z={z}>
          <InviteFriends k={spec.k} url={spec.url} name={spec.name} onDone={close} />
        </Sheet>
      );
    case 'username':
      return (
        <Sheet title="Your username" onClose={close} size="sm" z={z}>
          <UsernameSheet onDone={close} />
        </Sheet>
      );
    case 'friend-invite':
      return (
        <Sheet title="Invite friends" onClose={close} size="sm" z={z}>
          <FriendInvite onDone={close} />
        </Sheet>
      );
    case 'friend-join':
      return (
        <Sheet title={spec.code?.startsWith('group=') ? 'Join a group' : 'Connect on PULSE'} onClose={close} size="sm" z={z}>
          <FriendJoin code={spec.code} onDone={close} />
        </Sheet>
      );
    case 'auth-nudge':
      return (
        <Sheet title={`Save your PULSE, ${state.user.name}`} onClose={close} size="sm" z={z}>
          <AuthNudge onDone={close} />
        </Sheet>
      );
    case 'member-card':
      return (
        <Sheet title="Your member card" onClose={close} size="sm" z={z}>
          <MemberCardSheet onDone={close} />
        </Sheet>
      );
    case 'split-edit':
      return (
        <Sheet title="Edit expense" onClose={close} size="sm" z={z}>
          <SplitEdit splitId={spec.splitId} onDone={close} />
        </Sheet>
      );
    case 'person-merge':
      return (
        <Sheet title="Same person twice?" onClose={close} size="sm" z={z}>
          <PersonMerge personId={spec.personId} onDone={close} />
        </Sheet>
      );
    case 'income-form':
      return (
        <Sheet title={spec.incomeId ? 'Edit income' : 'Add income source'} onClose={close} size="sm" z={z}>
          <IncomeForm incomeId={spec.incomeId} onDone={close} />
        </Sheet>
      );
    case 'account-form':
      return (
        <Sheet title={spec.holding ? (spec.accountId ? 'Edit holding' : 'Add holding') : spec.accountId ? 'Edit account' : 'Add account'} onClose={close} size="sm" z={z}>
          <AccountForm accountId={spec.accountId} holding={spec.holding} onDone={close} />
        </Sheet>
      );
    case 'category-form':
      return (
        <Sheet title={spec.categoryId ? 'Edit category' : 'New category'} onClose={close} z={z}>
          <CategoryForm categoryId={spec.categoryId} kind={spec.kind} name={spec.name} onSaved={spec.onSaved} onDone={close} />
        </Sheet>
      );
    case 'erase':
      return (
        <Sheet title="Erase all data?" onClose={close} size="sm" z={z}>
          <EraseForm onDone={close} />
        </Sheet>
      );
    case 'install':
      return (
        <Sheet title="Keep PULSE on your home screen" onClose={close} size="sm" z={z}>
          <InstallPrompt onDone={close} />
        </Sheet>
      );
    case 'insurance-form':
      return (
        <Sheet title={spec.insuranceId ? 'Edit policy' : 'Add insurance'} onClose={close} z={z}>
          <InsuranceForm insuranceId={spec.insuranceId} onDone={close} />
        </Sheet>
      );
    case 'inv-growth':
      return (
        <Sheet title="What this could grow to" onClose={close} z={z}>
          <InvestGrowth />
        </Sheet>
      );
    case 'inv-debits':
      return (
        <Sheet title="Recent debits" onClose={close} z={z}>
          <InvestDebits />
        </Sheet>
      );
    case 'investment-form':
      return (
        <Sheet title={spec.investmentId ? 'Edit investment' : 'Add investment'} onClose={close} z={z}>
          <InvestmentForm investmentId={spec.investmentId} onDone={close} />
        </Sheet>
      );
    case 'card-form':
      return (
        <Sheet title={spec.cardId ? 'Edit card' : 'Add credit card'} onClose={close} z={z}>
          <CardForm cardId={spec.cardId} onDone={close} />
        </Sheet>
      );
    case 'debt-form':
      return (
        <Sheet title={spec.debtId ? 'Edit loan' : 'Add a loan'} onClose={close} size="sm" z={z}>
          <DebtForm debtId={spec.debtId} onDone={close} />
        </Sheet>
      );
    case 'debt-early':
      return (
        <Sheet title="Paid early or extra" onClose={close} size="sm" z={z}>
          <DebtEarlyForm debtId={spec.debtId} onDone={close} />
        </Sheet>
      );
    case 'wrapped':
      return (
        <Sheet title="PULSE Wrapped" onClose={close} z={z}>
          <WrappedStory year={spec.year} />
        </Sheet>
      );
    case 'rewind':
      return (
        <Sheet title="PULSE Rewind" onClose={close} z={z}>
          <RewindStory month={spec.month} />
        </Sheet>
      );
    case 'command':
      return (
        <Sheet title="Search" hideTitle onClose={close} z={z}>
          <div className="pt-8 md:pt-6">
            <CommandBar initial={spec.query} onClose={close} />
          </div>
        </Sheet>
      );
    case 'recap':
      return (
        <Sheet title="Monthly recap" onClose={close} size="full" tone="bg" z={z}>
          <MoneyRecap onClose={close} month={spec.month} />
        </Sheet>
      );
    case 'ai':
      return (
        <Sheet title="PULSE AI" onClose={close} size="full" tone="bg" z={z}>
          <AIChat initial={spec.ask} />
        </Sheet>
      );
    case 'confirm':
      return (
        <Sheet title={spec.title} onClose={close} size="sm" z={z}>
          <p className="text-[15px] text-ink2">{spec.body}</p>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button type="button" className="btn-quiet" onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className="btn bg-neg text-white"
              onClick={() => {
                spec.run();
                close();
              }}
            >
              {spec.confirm}
            </button>
          </div>
        </Sheet>
      );
  }
}

export function SheetHost() {
  const ui = useUI();
  return (
    <>
      {ui.sheets.map((s, i) => (
        <SheetFor key={`${i}-${s.type}`} spec={s} z={i} />
      ))}
    </>
  );
}
