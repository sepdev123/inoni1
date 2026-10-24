import { useContext } from 'react';
import { SchoolProfileContext } from './schoolProfileContext';

export function useSchoolProfile() {
  return useContext(SchoolProfileContext);
}
