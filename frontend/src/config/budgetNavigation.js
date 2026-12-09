import {
  Activity, BarChart3, BookOpenCheck, CircleDollarSign, ClipboardCheck, FileText, Settings,
  TrendingDown, TrendingUp,
} from 'lucide-react';

export const budgetNavigation = [
  { title: 'Dashboard', icon: BarChart3, items: [
    ['Budget Dashboard', 'dashboard'], ['Financial Overview', 'dashboard'],
    ['Budget vs Actual', 'budgets'], ['Budget Utilization', 'budgets'], ['Financial Alerts', 'budgets'],
  ] },
  { title: 'Budget Planning', icon: BookOpenCheck, items: [
    ['All Budgets', 'budgets'], ['Create Budget', 'create-budget'], ['Annual Budgets', 'budgets:annual'],
    ['Term Budgets', 'budgets:term'], ['Quarterly Budgets', 'budgets:quarterly'], ['Monthly Budgets', 'budgets:monthly'],
    ['Budget Allocations', 'budgets'], ['Budget Evaluations', 'budgets:evaluation_required'],
    ['Budget Revisions', 'revisions'], ['Financial Periods', 'settings'],
  ] },
  { title: 'Income and Finance Sources', icon: TrendingUp, items: [
    ['Income Overview', 'income'], ['School Fees', 'income:School Fees'], ['Feeding Income', 'income:School Feeding'],
    ['Transport Income', 'income:Transport'], ['School Materials Income', 'income:School Materials'],
    ['School Uniform Income', 'income:School Uniform'], ['Donations and Grants', 'income'],
    ['Other Income', 'income'], ['Income Transactions', 'income'], ['Outstanding Income', 'income:outstanding'],
    ['Income Reports', 'income'],
  ] },
  { title: 'Expense Management', icon: TrendingDown, items: [
    ['Expense Overview', 'expenses'], ['Create Expense', 'create-expense'], ['All Expenses', 'expenses'],
    ['Pending Expenses', 'expenses:pending'], ['Approved Expenses', 'expenses:approved'],
    ['Partially Paid Expenses', 'expenses:partial'], ['Paid Expenses', 'expenses:paid'],
    ['Rejected Expenses', 'expenses:rejected'], ['Cancelled Expenses', 'expenses:cancelled'],
    ['Expense Categories', 'settings'], ['Suppliers and Beneficiaries', 'expenses'],
    ['Expense Documents', 'expenses'], ['Expense Reports', 'reports'],
  ] },
  { title: 'Budget Approvals', icon: ClipboardCheck, items: [
    ['Approval Dashboard', 'approvals'], ['Pending Budget Approvals', 'approvals:budgets'],
    ['Pending Expense Approvals', 'approvals:expenses'], ['Budget Revision Approvals', 'revisions:pending'],
    ['Approval History', 'audit'], ['Rejected Requests', 'budgets:rejected'],
  ] },
  { title: 'Payments', icon: CircleDollarSign, items: [
    ['Payment Overview', 'payments'], ['Record Payment', 'payments'], ['Payment History', 'payments'],
    ['Partial Payments', 'expenses:partial'], ['Unpaid Approved Expenses', 'expenses:approved'],
    ['Reversed Payments', 'payments'], ['Payment Reports', 'reports'],
  ] },
  { title: 'Monitoring', icon: Activity, items: [
    ['Budget vs Actual', 'budgets'], ['Available Budget', 'dashboard'], ['Remaining Balance', 'dashboard'],
    ['Finance Category Performance', 'reports'], ['Department Budgets', 'budgets'],
    ['Budget Overruns', 'budgets:overrun'], ['Budget Commitments', 'budgets'],
    ['Financial Alerts', 'budgets:overrun'], ['Budget Evaluation History', 'evaluations'],
  ] },
  { title: 'Financial Reports', icon: FileText, items: [
    ['Financial Summary', 'reports'], ['Annual Budget Report', 'budgets:annual'],
    ['Term Budget Report', 'budgets:term'], ['Monthly Budget Report', 'budgets:monthly'],
    ['Income Report', 'income'], ['Expense Report', 'expenses'], ['Budget Variance Report', 'reports'],
    ['Finance Category Report', 'reports'], ['Cash Flow Report', 'reports'],
    ['Outstanding Payments', 'expenses:approved'], ['Audit Report', 'audit'],
  ] },
  { title: 'Settings', icon: Settings, items: [
    ['Budget Settings', 'settings'], ['Financial Years', 'settings'], ['Academic Years and Terms', 'settings'],
    ['Finance Categories', 'settings'], ['Approval Rules', 'settings'], ['Budget Limits', 'settings'],
    ['Notification Settings', 'settings'], ['Document Settings', 'settings'], ['Permissions', 'settings'],
    ['Audit Logs', 'audit'],
  ] },
];

const slug = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const budgetNavigationPages = budgetNavigation.flatMap((group) => group.items.map(([label, target], index) => ({
  id: `budget-master-${slug(group.title)}-${index + 1}`,
  groupTitle: group.title,
  label,
  target,
})));
