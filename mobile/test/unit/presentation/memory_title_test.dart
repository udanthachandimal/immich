import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:immich_mobile/domain/models/asset/base_asset.model.dart';
import 'package:immich_mobile/domain/models/memory.model.dart';
import 'package:immich_mobile/generated/translations.g.dart';
import 'package:immich_mobile/presentation/widgets/memory/memory_title.widget.dart';

import '../factories/remote_asset_factory.dart';
import 'presentation_context.dart';

void main() {
  late PresentationContext context;

  setUp(() async => context = await PresentationContext.create());
  tearDown(() async => await context.dispose());

  Memory newMemory({
    required MemoryTypeEnum type,
    required int year,
    String? personName,
    String? locationLabel,
  }) => Memory(
    id: 'memory-1',
    createdAt: DateTime(2026),
    updatedAt: DateTime(2026),
    ownerId: 'user-1',
    type: type,
    data: MemoryData(year: year, personName: personName, locationLabel: locationLabel),
    isSaved: false,
    memoryAt: DateTime(2026),
    assets: [],
  );

  Widget titleOf(Memory memory, {RemoteAsset? asset}) =>
      Builder(builder: (context) => Text(getMemoryTitle(context.t, memory, asset: asset)));

  RemoteAsset newAssetTakenIn(int year) =>
      RemoteAssetFactory.create().copyWith(createdAt: DateTime(year, 9, 28, 12).toUtc());

  group('getMemoryTitle', () {
    testWidgets('returns years ago for an on this day memory', (tester) async {
      final memory = newMemory(type: MemoryTypeEnum.onThisDay, year: DateTime.now().year - 3);

      await tester.pumpTestWidget(context, titleOf(memory));

      expect(find.text('3 years ago'), findsOneWidget);
    });

    testWidgets('returns the person name for a birthday memory', (tester) async {
      final memory = newMemory(type: MemoryTypeEnum.birthday, year: 1990, personName: 'Alice');

      await tester.pumpTestWidget(context, titleOf(memory));

      expect(find.text("Alice's birthday"), findsOneWidget);
    });

    testWidgets('returns unknown for a birthday memory without a person name', (tester) async {
      final memory = newMemory(type: MemoryTypeEnum.birthday, year: 1990);

      await tester.pumpTestWidget(context, titleOf(memory));

      expect(find.text('Unknown'), findsOneWidget);
    });

    for (final (age, expected) in [(1, "Alice's birthday · 1 year old"), (20, "Alice's birthday · 20 years old")]) {
      testWidgets('returns "$expected" for an asset taken at age $age', (tester) async {
        final memory = newMemory(type: MemoryTypeEnum.birthday, year: 1990, personName: 'Alice');

        await tester.pumpTestWidget(context, titleOf(memory, asset: newAssetTakenIn(1990 + age)));

        expect(find.text(expected), findsOneWidget);
      });
    }

    testWidgets('omits the age for an asset taken in the birth year', (tester) async {
      final memory = newMemory(type: MemoryTypeEnum.birthday, year: 1990, personName: 'Alice');

      await tester.pumpTestWidget(context, titleOf(memory, asset: newAssetTakenIn(1990)));

      expect(find.text("Alice's birthday"), findsOneWidget);
    });

    testWidgets('ignores the asset for an on this day memory', (tester) async {
      final memory = newMemory(type: MemoryTypeEnum.onThisDay, year: DateTime.now().year - 3);

      await tester.pumpTestWidget(context, titleOf(memory, asset: newAssetTakenIn(2015)));

      expect(find.text('3 years ago'), findsOneWidget);
    });

    testWidgets('returns name and years ago for a thenAndNow memory with a name', (tester) async {
      final memory = newMemory(type: MemoryTypeEnum.thenAndNow, year: 2015, personName: 'Alice');
      final yearsAgo = DateTime.now().year - 2015;

      await tester.pumpTestWidget(context, titleOf(memory));

      expect(find.text('Alice · $yearsAgo years ago'), findsOneWidget);
    });

    testWidgets('returns years ago for a thenAndNow memory without a name', (tester) async {
      final memory = newMemory(type: MemoryTypeEnum.thenAndNow, year: 2015);
      final yearsAgo = DateTime.now().year - 2015;

      await tester.pumpTestWidget(context, titleOf(memory));

      expect(find.text('$yearsAgo years ago'), findsOneWidget);
    });

    testWidgets('returns location and year for a trip memory', (tester) async {
      final memory = newMemory(type: MemoryTypeEnum.trip, year: 2023, locationLabel: 'Ella, Sri Lanka');

      await tester.pumpTestWidget(context, titleOf(memory));

      expect(find.text('Ella, Sri Lanka (2023)'), findsOneWidget);
    });

    testWidgets('returns fallback for a trip memory without location', (tester) async {
      final memory = newMemory(type: MemoryTypeEnum.trip, year: 2023);

      await tester.pumpTestWidget(context, titleOf(memory));

      expect(find.text('Trip 2023'), findsOneWidget);
    });

    testWidgets('returns best of year for a yearHighlight memory', (tester) async {
      final memory = newMemory(type: MemoryTypeEnum.yearHighlight, year: 2022);

      await tester.pumpTestWidget(context, titleOf(memory));

      expect(find.text('Best of 2022'), findsOneWidget);
    });

    testWidgets('returns location year for a collage memory with location', (tester) async {
      final memory = newMemory(type: MemoryTypeEnum.collage, year: 2021, locationLabel: 'Tokyo');

      await tester.pumpTestWidget(context, titleOf(memory));

      expect(find.text('Tokyo 2021'), findsOneWidget);
    });

    testWidgets('returns highlights year for a videoHighlight memory without location', (tester) async {
      final memory = newMemory(type: MemoryTypeEnum.videoHighlight, year: 2020);

      await tester.pumpTestWidget(context, titleOf(memory));

      expect(find.text('Highlights 2020'), findsOneWidget);
    });
  });
}
