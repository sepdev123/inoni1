import SchoolUniformPage from './SchoolUniformPage';

export default function SchoolSuppliesPage({ user, t, category, title, onBack }) {
  return <SchoolUniformPage
    user={user}
    t={t}
    onBack={onBack}
    category={category}
    title={title}
  />;
}
