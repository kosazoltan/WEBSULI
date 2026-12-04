// Web Push Notifications Server Utility
// Anyagok Profiknak Platform

import webPush from 'web-push';
import { storage } from './storage';
import { logger } from "./lib/logger";
import { vapidSubject } from "./lib/vapid-subject";
import { deliverPush, type PushSendDeps } from "./push-delivery";

// Initialize VAPID configuration
const vapidPublicKey = process.env.PUBLIC_VAPID_KEY;
const vapidPrivateKey = process.env.PRIVATE_VAPID_KEY;
const vapidEmail = vapidSubject();

let vapidConfigured = false;

if (vapidPublicKey && vapidPrivateKey) {
  try {
    webPush.setVapidDetails(vapidEmail, vapidPublicKey, vapidPrivateKey);
    vapidConfigured = true;
    logger.info('[PUSH] VAPID configured successfully');
  } catch (error: unknown) {
    const err = error instanceof Error ? error : new Error(String(error));
    logger.warn('[PUSH] VAPID configuration failed:', err.message);
    logger.warn('[PUSH] Push notifications disabled - invalid VAPID keys');
  }
} else {
  logger.warn('[PUSH] VAPID keys not found - push notifications disabled');
}

const pushDeps: PushSendDeps = {
  send: async (sub, payload) => { await webPush.sendNotification(sub, payload); },
  remove: (endpoint) => storage.deletePushSubscription(endpoint).then(() => undefined),
};

export interface PushNotificationPayload {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  tag?: string;
  url?: string;
  requireInteraction?: boolean;
  actions?: Array<{
    action: string;
    title: string;
    icon?: string;
  }>;
}

/**
 * Send push notification to all subscribed users
 */
export async function sendPushToAll(payload: PushNotificationPayload): Promise<{
  sent: number;
  failed: number;
  total: number;
}> {
  if (!vapidConfigured) {
    logger.warn('[PUSH] Cannot send notifications - VAPID not configured');
    return { sent: 0, failed: 0, total: 0 };
  }

  try {
    const subscriptions = await storage.getAllPushSubscriptions();
    
    if (subscriptions.length === 0) {
      logger.info('[PUSH] No active subscriptions');
      return { sent: 0, failed: 0, total: 0 };
    }

    const notificationPayload = JSON.stringify({
      title: payload.title,
      body: payload.body,
      icon: payload.icon || '/icon-192.png',
      badge: payload.badge || '/favicon.ico',
      tag: payload.tag || 'anyagok-profiknak',
      requireInteraction: payload.requireInteraction || false,
      actions: payload.actions || [],
      data: {
        url: payload.url || '/',
        timestamp: Date.now(),
      }
    });

    // P-054 J8: send-time guard (endpoint + keys re-validated, invalid rows removed), 404/410 cleanup, bounded concurrency.
    const r = await deliverPush(subscriptions, notificationPayload, pushDeps);
    logger.info(`[PUSH] Notification sent: ${r.sent} success, ${r.failed} failed, ${r.skipped} invalid, ${r.total} total`);
    return { sent: r.sent, failed: r.failed + r.skipped, total: r.total };
  } catch (error: unknown) {
    logger.error('[PUSH] Error sending notifications:', error);
    throw error;
  }
}

/**
 * Send push notification to specific user
 */
export async function sendPushToUser(userId: string, payload: PushNotificationPayload): Promise<{
  sent: number;
  failed: number;
  total: number;
}> {
  if (!vapidConfigured) {
    logger.warn('[PUSH] Cannot send notifications - VAPID not configured');
    return { sent: 0, failed: 0, total: 0 };
  }

  try {
    const subscriptions = await storage.getUserPushSubscriptions(userId);
    
    if (subscriptions.length === 0) {
      logger.info(`[PUSH] No subscriptions for user ${userId}`);
      return { sent: 0, failed: 0, total: 0 };
    }

    const notificationPayload = JSON.stringify({
      title: payload.title,
      body: payload.body,
      icon: payload.icon || '/icon-192.png',
      badge: payload.badge || '/favicon.ico',
      tag: payload.tag || 'anyagok-profiknak',
      requireInteraction: payload.requireInteraction || false,
      actions: payload.actions || [],
      data: {
        url: payload.url || '/',
        timestamp: Date.now(),
      }
    });

    // P-054 J8: the same guarded delivery as sendPushToAll.
    const r = await deliverPush(subscriptions, notificationPayload, pushDeps);
    return { sent: r.sent, failed: r.failed + r.skipped, total: r.total };
  } catch (error: unknown) {
    logger.error('[PUSH] Error sending user notification:', error);
    throw error;
  }
}

/**
 * Send notification about new material upload
 */
export async function sendNewMaterialNotification(materialTitle: string, materialId: string): Promise<void> {
  try {
    // Use CUSTOM_DOMAIN for production (websuli.vip)
    const baseUrl = process.env.CUSTOM_DOMAIN 
      ? `https://${process.env.CUSTOM_DOMAIN}`
      : (process.env.REPL_ID 
        ? `https://${process.env.REPL_ID}.replit.dev`
        : 'https://websuli.vip');
    
    const materialUrl = `${baseUrl}/preview/${materialId}`;
    
    await sendPushToAll({
      title: '📚 Új tananyag érkezett!',
      body: materialTitle,
      tag: `new-material-${materialId}`,
      url: materialUrl,
      requireInteraction: false,
    });
    
    logger.info(`[PUSH] New material notification sent for: ${materialTitle}`);
  } catch (error: unknown) {
    logger.error('[PUSH] Error sending new material notification:', error);
  }
}

/**
 * Send notification to admin about material view
 */
export async function sendMaterialViewNotification(
  adminUserId: string, 
  userName: string, 
  materialTitle: string,
  materialId: string
): Promise<void> {
  try {
    // Use CUSTOM_DOMAIN for production (websuli.vip)
    const baseUrl = process.env.CUSTOM_DOMAIN 
      ? `https://${process.env.CUSTOM_DOMAIN}`
      : (process.env.REPL_ID 
        ? `https://${process.env.REPL_ID}.replit.dev`
        : 'https://websuli.vip');
    
    const materialUrl = `${baseUrl}/preview/${materialId}`;
    
    await sendPushToUser(adminUserId, {
      title: '👀 Tananyag megtekintve',
      body: `${userName} megnyitotta: ${materialTitle}`,
      tag: `material-view-${materialId}`,
      url: materialUrl,
      requireInteraction: false,
    });
    
    logger.info(`[PUSH] Material view notification sent to admin for: ${materialTitle}`);
  } catch (error: unknown) {
    logger.error('[PUSH] Error sending material view notification:', error);
  }
}
