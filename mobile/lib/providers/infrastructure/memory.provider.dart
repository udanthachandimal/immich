import 'dart:async';

import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/domain/models/memory.model.dart';
import 'package:immich_mobile/domain/services/memory.service.dart';
import 'package:immich_mobile/domain/services/ntfy_notification.service.dart';
import 'package:immich_mobile/providers/infrastructure/db.provider.dart';
import 'package:immich_mobile/providers/user.provider.dart';

// In-memory guard so ntfy fires at most once per calendar day per app session.
String? _lastNtfyDate;

final memoryLaneProvider = FutureProvider.autoDispose<List<Memory>>((ref) async {
  final (userId, enabled) = ref.watch(currentUserProvider.select((user) => (user?.id, user?.memoryEnabled ?? true)));
  if (userId == null || !enabled) {
    return const [];
  }

  final now = DateTime.now();
  final nextMidnight = DateTime(now.year, now.month, now.day + 1);
  final timer = Timer(nextMidnight.difference(now) + const Duration(seconds: 5), ref.invalidateSelf);
  ref.onDispose(timer.cancel);

  final service = MemoryService(ref.watch(driftProvider).memoryRepository);
  final memories = await service.getMemoryLane(userId);

  if (memories.isNotEmpty) {
    final todayStr = '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
    if (_lastNtfyDate != todayStr) {
      _lastNtfyDate = todayStr;
      await NtfyNotificationService.sendMemoriesReady(memories.length);
    }
  }

  return memories;
});

final allMemoriesProvider = FutureProvider.autoDispose.family<List<Memory>, bool>((ref, onlyFavorites) {
  final (userId, enabled) = ref.watch(currentUserProvider.select((user) => (user?.id, user?.memoryEnabled ?? true)));
  if (userId == null || !enabled) {
    return const [];
  }

  final service = MemoryService(ref.watch(driftProvider).memoryRepository);
  return service.getAll(userId, onlyFavorites: onlyFavorites);
});
