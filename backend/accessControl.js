function isPlatformAdminRole(role) {
  return role === 'super_admin';
}

function normalizeRole(role) {
  return role === 'admin' ? 'school_admin' : role;
}

function canAccessUser(actor, target) {
  return !(normalizeRole(actor?.role) === 'school_admin' && target?.role === 'school_director');
}

function canChangeUserRole(actor, target) {
  return canAccessUser(actor, target);
}

function canAssignUserRole(actor, targetRole) {
  const actorRole = normalizeRole(actor?.role);
  return targetRole !== 'school_admin' || actorRole === 'school_director' || isPlatformAdminRole(actorRole);
}

function canCreateUserRole(actor, targetRole) {
  const actorRole = normalizeRole(actor?.role);
  if (targetRole === 'school_admin') {
    return ['school_director', 'school_admin'].includes(actorRole) || isPlatformAdminRole(actorRole);
  }
  if (isPlatformAdminRole(actorRole)) return true;
  if (!canAssignUserRole(actor, targetRole)) return false;
  if (!['school_admin', 'school_director', 'dos'].includes(actorRole)) return false;
  return !['school_admin', 'school_director', 'super_admin'].includes(targetRole);
}

function getEffectiveSchoolId(user) {
  if (!user || isPlatformAdminRole(user.role)) return null;
  const schoolId = user.schoolId ?? user.school_id;
  if (schoolId === null || schoolId === undefined || schoolId === '') return null;
  const numericSchoolId = Number(schoolId);
  return Number.isSafeInteger(numericSchoolId) && numericSchoolId > 0 ? numericSchoolId : null;
}

function getManagedUserScope(user) {
  if (isPlatformAdminRole(user?.role)) return { clause: '', values: [] };
  const schoolId = getEffectiveSchoolId(user);
  if (!schoolId) return null;
  return {
    clause: " AND school_id = ? AND role <> 'super_admin'",
    values: [schoolId],
  };
}

function authorize(...roles) {
  const allowedRoles = new Set();
  for (const role of roles) {
    const normalizedRole = normalizeRole(role);
    if (normalizedRole === 'super_admin') {
      allowedRoles.add(normalizedRole);
      continue;
    }
    if (normalizedRole === 'school_admin') {
      allowedRoles.add('school_admin');
      allowedRoles.add('super_admin');
      allowedRoles.add('school_director');
      continue;
    }
    if (normalizedRole === 'school_director') {
      allowedRoles.add(normalizedRole);
      allowedRoles.add('school_admin');
      allowedRoles.add('super_admin');
      continue;
    }
    allowedRoles.add(normalizedRole);
  }
  return (req, res, next) => (allowedRoles.has(normalizeRole(req.user.role))
    ? next()
    : res.status(403).json({ error: 'You do not have permission for this resource.' }));
}

module.exports = {
  authorize,
  canAssignUserRole,
  canAccessUser,
  canCreateUserRole,
  canChangeUserRole,
  getEffectiveSchoolId,
  getManagedUserScope,
  isPlatformAdminRole,
  normalizeRole,
};
