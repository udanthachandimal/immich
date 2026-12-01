import 'package:flutter/material.dart';
import 'package:immich_mobile/domain/models/store.model.dart';
import 'package:immich_mobile/domain/services/store.service.dart';

/// Settings panel for ntfy push notifications for new memories.
/// Users configure a topic URL (e.g. https://ntfy.sh/my-immich-topic) and
/// subscribe to the same URL in their ntfy app to receive alerts when new
/// memories are ready each day.
class NtfyMemorySettings extends StatefulWidget {
  const NtfyMemorySettings({super.key});

  @override
  State<NtfyMemorySettings> createState() => _NtfyMemorySettingsState();
}

class _NtfyMemorySettingsState extends State<NtfyMemorySettings> {
  late bool _enabled;
  late final TextEditingController _controller;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _enabled = StoreService.I.tryGet(StoreKey.ntfyMemoriesEnabled) ?? false;
    _controller = TextEditingController(text: StoreService.I.tryGet(StoreKey.ntfyTopicUrl) ?? '');
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      await StoreService.I.put(StoreKey.ntfyMemoriesEnabled, _enabled);
      await StoreService.I.put(StoreKey.ntfyTopicUrl, _controller.text.trim());
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('ntfy settings saved'), duration: Duration(seconds: 2)),
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        SwitchListTile.adaptive(
          value: _enabled,
          onChanged: (v) => setState(() => _enabled = v),
          title: const Text('Enable memories notifications'),
          subtitle: const Text('Send a push notification when new memories are ready today'),
        ),
        if (_enabled) ...[
          const SizedBox(height: 16),
          Text('ntfy topic URL', style: theme.textTheme.labelLarge),
          const SizedBox(height: 6),
          TextField(
            controller: _controller,
            decoration: const InputDecoration(
              hintText: 'https://ntfy.sh/my-immich-memories',
              border: OutlineInputBorder(),
              isDense: true,
            ),
            keyboardType: TextInputType.url,
            autocorrect: false,
          ),
          const SizedBox(height: 8),
          Text(
            'Subscribe to this same URL in the ntfy app to receive notifications.',
            style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
          ),
          const SizedBox(height: 20),
          FilledButton(
            onPressed: _saving ? null : _save,
            child: _saving
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                  )
                : const Text('Save'),
          ),
        ] else ...[
          const SizedBox(height: 20),
          FilledButton(onPressed: _saving ? null : _save, child: const Text('Save')),
        ],
      ],
    );
  }
}
