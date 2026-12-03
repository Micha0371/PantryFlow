import { AuthGate } from '@/components/AuthGate';
import React from 'react';
import { Stack } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { Redirect } from 'expo-router';

export default function AuthLayout() {
  const { session, loading, credentialOp, recoverySession } = useAuth();
  // A session under a credential marker (or a recovery session) is not a signed-in app: the gate below decides where it goes.
  if (!loading && session && !credentialOp && !recoverySession) return <Redirect href="/(tabs)" />;
  return <AuthGate allowReauth><Stack screenOptions={{ headerShown: false }} /></AuthGate>;
}
