// src/components/ProtectedRoute.jsx
import React, { useEffect } from 'react';
import { verifyJwt } from '../services/authService';

export default function ProtectedRoute({
  allowedRoles = [],
  token = '',
  onRedirect,
  children,
}) {
  const check = verifyJwt(token);
  const isAuthenticated = check.valid && check.payload?.status === 'active' && !check.payload?.mustChangePassword;
  const userRole = check.payload?.role;
  const isAuthorized =
    isAuthenticated && (allowedRoles.length === 0 || allowedRoles.includes(userRole));

  useEffect(() => {
    if (!isAuthenticated) {
      onRedirect?.('/');
      return;
    }
    if (!isAuthorized && userRole) {
      onRedirect?.(`/${userRole}`);
    }
  }, [isAuthenticated, isAuthorized, userRole, onRedirect]);

  if (!isAuthenticated || !isAuthorized) {
    return null;
  }

  return <>{children}</>;
}
