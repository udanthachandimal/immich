import 'package:flutter/material.dart';
import 'package:immich_mobile/domain/models/asset/base_asset.model.dart';
import 'package:immich_mobile/domain/models/memory.model.dart';
import 'package:immich_mobile/extensions/datetime_extensions.dart';
import 'package:immich_mobile/extensions/object_extensions.dart';
import 'package:immich_mobile/generated/translations.g.dart';
import 'package:intl/intl.dart';

/// [asset] adds the age at that asset to birthday titles
String getMemoryTitle(Translations t, Memory memory, {RemoteAsset? asset, bool preferDate = false}) =>
    switch (memory.type) {
      MemoryTypeEnum.onThisDay =>
        preferDate
            ? DateFormat.yMMMMd(resolvedDateTimeLocale()).format(memory.memoryAt)
            : t.years_ago(years: DateTime.now().year - memory.data.year),
      MemoryTypeEnum.birthday => _getBirthdayTitle(t, memory.data, asset),
      MemoryTypeEnum.thenAndNow => _getThenAndNowTitle(memory.data),
      MemoryTypeEnum.trip => _getTripTitle(memory.data),
      MemoryTypeEnum.yearHighlight => 'Best of ${memory.data.year}',
      MemoryTypeEnum.collage => _getCollageTitle(memory.data),
      MemoryTypeEnum.videoHighlight => _getVideoHighlightTitle(memory.data),
    };

String _getThenAndNowTitle(MemoryData data) {
  final name = data.personName;
  final yearsAgo = DateTime.now().year - data.year;
  if (name == null || name.isEmpty) {
    return '$yearsAgo years ago';
  }
  return '$name · $yearsAgo years ago';
}

String _getTripTitle(MemoryData data) {
  final loc = data.locationLabel;
  if (loc == null || loc.isEmpty) {
    return 'Trip ${data.year}';
  }
  return '$loc (${data.year})';
}

String _getCollageTitle(MemoryData data) {
  final loc = data.locationLabel;
  return loc != null && loc.isNotEmpty ? '$loc ${data.year}' : 'Collage ${data.year}';
}

String _getVideoHighlightTitle(MemoryData data) {
  final loc = data.locationLabel;
  return loc != null && loc.isNotEmpty ? '$loc ${data.year}' : 'Highlights ${data.year}';
}

String _getBirthdayTitle(Translations t, MemoryData data, RemoteAsset? asset) {
  final name = data.personName;
  if (name == null || name.isEmpty) {
    return t.unknown;
  }

  final age = asset?.let((asset) => asset.createdAt.toLocal().year - data.year);
  if (age == null || age < 1) {
    return t.birthday_memory_title(name: name);
  }

  return t.birthday_memory_title_with_age(name: name, age: age);
}

class MemoryTitle extends StatelessWidget {
  final Memory memory;
  final TextStyle? style;

  /// If true, the title will prefer to display a full date, if that is an option (onThisDay)
  final bool preferDate;

  const MemoryTitle({super.key, required this.memory, this.style, this.preferDate = false});

  IconData? _typeIcon() => switch (memory.type) {
    MemoryTypeEnum.birthday => Icons.cake_rounded,
    MemoryTypeEnum.thenAndNow => Icons.people_rounded,
    MemoryTypeEnum.trip => Icons.map_rounded,
    MemoryTypeEnum.yearHighlight => Icons.stars_rounded,
    MemoryTypeEnum.collage => Icons.photo_library_rounded,
    MemoryTypeEnum.videoHighlight => Icons.play_circle_rounded,
    _ => null,
  };

  @override
  Widget build(BuildContext context) {
    final title = getMemoryTitle(context.t, memory, preferDate: preferDate);
    final icon = _typeIcon();
    if (icon == null) {
      return Text(title, style: style);
    }

    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, color: style?.color, size: 20),
        const SizedBox(height: 4),
        Text(title, style: style, maxLines: 2, overflow: TextOverflow.ellipsis),
      ],
    );
  }
}
