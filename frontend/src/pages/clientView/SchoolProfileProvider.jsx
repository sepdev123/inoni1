import { SchoolProfileContext } from './schoolProfileContext';

export function SchoolProfileProvider({ value, children }) {
  return <SchoolProfileContext.Provider value={value}>{children}</SchoolProfileContext.Provider>;
}
