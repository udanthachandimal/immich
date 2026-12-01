import 'package:http/http.dart' as http;
import 'package:immich_mobile/domain/models/store.model.dart';
import 'package:immich_mobile/domain/services/store.service.dart';
import 'package:logging/logging.dart';

/// Sends push notifications to a user-configured ntfy topic when new memories
/// are ready. This is a client-triggered notification that fires when the app
/// loads a fresh set of memories for the day.
class NtfyNotificationService {
  static const _headers = {'Content-Type': 'text/plain; charset=utf-8'};
  static final _log = Logger('NtfyNotificationService');

  /// Sends a notification to the configured ntfy topic URL.
  /// No-ops silently if ntfy is not configured or is disabled.
  static Future<void> sendMemoriesReady(int count) async {
    final enabled = StoreService.I.tryGet(StoreKey.ntfyMemoriesEnabled) ?? false;
    if (!enabled) return;

    final topicUrl = StoreService.I.tryGet(StoreKey.ntfyTopicUrl);
    if (topicUrl == null || topicUrl.isEmpty) return;

    final body = count == 1 ? 'You have 1 new memory today!' : 'You have $count new memories today!';
    try {
      await http.post(
        Uri.parse(topicUrl),
        headers: {
          ..._headers,
          'Title': 'Immich Memories',
          'Priority': 'default',
          'Tags': 'camera,sparkles',
        },
        body: body,
      );
    } catch (e) {
      _log.warning('Failed to send ntfy notification: $e');
    }
  }
}
