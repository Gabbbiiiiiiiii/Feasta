import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';

import '../../core/constants/status_constants.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_shadows.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import '../../core/widgets/widgets.dart';
import '../../shared/models/feasta_models.dart';
import '../../shared/widgets/loading_skeleton.dart';
import '../authentication/data/repositories/feasta_repository.dart';
import '../customer/provider_profile_screen.dart';

class ChatScreen extends StatefulWidget {
  final BookingModel? booking;
  final String? chatRoomId;
  final String? chatTitle;
  final String? providerId;
  final String? providerLogoUrl;
  final String currentRole;
  final int? initialUnreadCount;
  final FeastaRepository? repository;

  const ChatScreen({
    super.key,
    this.booking,
    this.chatRoomId,
    this.chatTitle,
    this.providerId,
    this.providerLogoUrl,
    required this.currentRole,
    this.initialUnreadCount,
    this.repository,
  }) : assert(
         booking != null || chatRoomId != null,
         'Either booking or chatRoomId must be provided.',
       );

  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  late final FeastaRepository repository =
      widget.repository ?? FeastaRepository();
  final TextEditingController messageController = TextEditingController();

  bool isSending = false;
  String? chatRoomId;
  String? _loadError;
  Stream<QuerySnapshot<Map<String, dynamic>>>? _messagesStream;
  String? _lastMarkedIncomingMessageId;
  bool _markingRead = false;

  ProviderModel? _provider;
  String? _resolvedLogoUrl;

  String get _effectiveProviderId =>
      (widget.providerId ?? widget.booking?.providerId ?? '').trim();

  String? get _effectiveLogoUrl {
    final fromProvider = _provider?.logoUrl?.trim();
    if (fromProvider != null && fromProvider.isNotEmpty) return fromProvider;
    final resolved = _resolvedLogoUrl?.trim();
    if (resolved != null && resolved.isNotEmpty) return resolved;
    final passed = widget.providerLogoUrl?.trim();
    if (passed != null && passed.isNotEmpty) return passed;
    return null;
  }

  @override
  void initState() {
    super.initState();
    _resolvedLogoUrl = widget.providerLogoUrl?.trim();
    final initialRoomId = widget.chatRoomId?.trim();
    if (initialRoomId != null && initialRoomId.isNotEmpty) {
      chatRoomId = initialRoomId;
      _messagesStream = repository.chatMessages(initialRoomId);
      if (widget.initialUnreadCount == null || widget.initialUnreadCount! > 0) {
        unawaited(_markChatAsReadSafely(initialRoomId));
      }
    } else {
      unawaited(_prepareChatRoom());
    }

    if (widget.currentRole == UserRoles.customer &&
        _effectiveProviderId.isNotEmpty) {
      unawaited(_loadProviderProfile(_effectiveProviderId));
    }
  }

  Future<void> _loadProviderProfile(String providerId) async {
    try {
      final provider = await repository.getProviderById(providerId);
      if (!mounted || provider == null) return;
      setState(() {
        _provider = provider;
        final logo = provider.logoUrl?.trim();
        if (logo != null && logo.isNotEmpty) {
          _resolvedLogoUrl = logo;
        }
      });
    } catch (_) {
      // Historical/private providers may not be publicly readable; keep fallback.
    }
  }

  Future<void> _prepareChatRoom() async {
    if (mounted && _loadError != null) {
      setState(() => _loadError = null);
    }

    try {
      final booking = widget.booking;
      if (booking == null) {
        throw Exception('This conversation is missing booking information.');
      }

      // Fast path: reuse an already-existing room without waiting for a
      // Cloud Function cold start; only call openProviderRequestChat to create
      // a room that does not exist yet.
      final existingId = await repository.findExistingChatRoomId(
        booking: booking,
      );
      final id =
          existingId ?? await repository.createChatRoom(booking: booking);

      if (!mounted) return;

      setState(() {
        chatRoomId = id;
        _messagesStream = repository.chatMessages(id);
        _loadError = null;
      });

      if (widget.initialUnreadCount == null || widget.initialUnreadCount! > 0) {
        unawaited(_markChatAsReadSafely(id));
      }
    } catch (error) {
      if (!mounted) return;
      final message = error.toString().replaceFirst('Exception: ', '').trim();
      setState(() {
        _loadError = message.isEmpty
            ? 'We couldn\'t load this conversation. Please try again.'
            : message;
      });
    }
  }

  Future<void> _markChatAsReadSafely(String roomId) async {
    if (_markingRead) return;
    _markingRead = true;
    try {
      await repository.markChatAsRead(chatRoomId: roomId);
    } catch (error) {
      debugPrint('FEASTA CHAT: markChatAsRead failed for $roomId: $error');
    } finally {
      _markingRead = false;
    }
  }

  void _retryMessagesStream() {
    final id = chatRoomId;
    if (id == null) {
      unawaited(_prepareChatRoom());
      return;
    }
    setState(() {
      _messagesStream = repository.chatMessages(id);
    });
  }

  void _openProviderProfile() {
    final provider = _provider;
    if (provider == null) return;
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) =>
            ProviderProfileScreen(provider: provider, repository: repository),
      ),
    );
  }

  Future<void> _sendMessage() async {
    final message = messageController.text.trim();

    if (message.isEmpty || chatRoomId == null) return;

    setState(() => isSending = true);

    try {
      await repository.sendMessage(chatRoomId: chatRoomId!, message: message);

      messageController.clear();
    } catch (e) {
      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceAll('Exception: ', ''))),
      );
    } finally {
      if (mounted) {
        setState(() => isSending = false);
      }
    }
  }

  String get chatTitle {
    final explicit = widget.chatTitle?.trim();
    if (explicit != null && explicit.isNotEmpty) {
      return explicit;
    }

    final providerName = _provider?.businessName.trim();
    if (widget.currentRole == UserRoles.customer &&
        providerName != null &&
        providerName.isNotEmpty) {
      return providerName;
    }

    final booking = widget.booking;
    if (booking == null) {
      return 'Conversation';
    }

    if (widget.currentRole == UserRoles.customer) {
      return booking.providerBusinessName;
    }

    return '${booking.customerFirstName} ${booking.customerLastName}';
  }

  String get _headerSubtitle {
    final packageName = widget.booking?.packageName.trim();
    if (packageName != null && packageName.isNotEmpty) {
      return packageName;
    }
    if (widget.currentRole == UserRoles.customer) {
      final location = _provider?.location.trim();
      if (location != null && location.isNotEmpty) {
        return location;
      }
      return 'FEASTA Provider';
    }
    return 'FEASTA Customer';
  }

  String _safeCurrentUid() {
    try {
      return repository.currentUid;
    } catch (_) {
      return '';
    }
  }

  @override
  void dispose() {
    messageController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isCustomer = widget.currentRole == UserRoles.customer;
    final logoUrl = _effectiveLogoUrl;
    final canOpenProfile = isCustomer && _provider != null;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        titleSpacing: 0,
        foregroundColor: AppColors.mainText,
        bottom: const PreferredSize(
          preferredSize: Size.fromHeight(1),
          child: Divider(height: 1, thickness: 1, color: AppColors.border),
        ),
        title: InkWell(
          onTap: canOpenProfile ? _openProviderProfile : null,
          borderRadius: BorderRadius.circular(AppRadius.medium),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 4),
            child: Row(
              children: [
                _ChatAvatar(
                  imageUrl: logoUrl,
                  displayName: chatTitle,
                  size: 38,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Row(
                        children: [
                          Flexible(
                            child: Text(
                              chatTitle,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: AppTypography.cardTitle.copyWith(
                                fontSize: 16,
                                fontWeight: FontWeight.w800,
                                color: AppColors.mainText,
                              ),
                            ),
                          ),
                          if (isCustomer && _provider?.isApproved == true) ...[
                            const SizedBox(width: 4),
                            const Icon(
                              Icons.verified_rounded,
                              size: 15,
                              color: AppColors.primaryStrong,
                            ),
                          ],
                        ],
                      ),
                      const SizedBox(height: 1),
                      Text(
                        _headerSubtitle,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: AppTypography.caption.copyWith(
                          fontSize: 12,
                          color: AppColors.secondaryTextAccessible,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        actions: [
          if (canOpenProfile)
            IconButton(
              tooltip: 'View provider profile',
              onPressed: _openProviderProfile,
              icon: const Icon(
                Icons.storefront_outlined,
                color: AppColors.primaryStrong,
              ),
            ),
        ],
      ),
      body: _loadError != null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: FeastaErrorState(
                  title: 'Conversation unavailable',
                  message: _loadError!,
                  onRetry: _prepareChatRoom,
                ),
              ),
            )
          : chatRoomId == null || _messagesStream == null
          ? const FeastaSkeletonChat()
          : Column(
              children: [
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 8,
                  ),
                  decoration: const BoxDecoration(
                    color: AppColors.primarySubtle,
                    border: Border(
                      bottom: BorderSide(color: AppColors.border),
                    ),
                  ),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Padding(
                        padding: EdgeInsets.only(top: 1),
                        child: Icon(
                          Icons.info_outline_rounded,
                          size: 16,
                          color: AppColors.primaryStrong,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'Messages are for coordination only. Schedule, venue, and cancellation changes must be submitted from your booking details.',
                          style: AppTypography.caption.copyWith(
                            color: AppColors.mainText,
                            height: 1.35,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                    stream: _messagesStream,
                    builder: (context, snapshot) {
                      if (snapshot.hasError) {
                        return Center(
                          child: Padding(
                            padding: const EdgeInsets.all(24),
                            child: FeastaErrorState(
                              title: 'Messages unavailable',
                              message:
                                  'We couldn\'t load messages right now. Check your connection and try again.',
                              onRetry: _retryMessagesStream,
                            ),
                          ),
                        );
                      }

                      if (!snapshot.hasData &&
                          snapshot.connectionState == ConnectionState.waiting) {
                        return const FeastaSkeletonChat();
                      }

                      final messages = snapshot.data?.docs ?? [];
                      final currentUid = _safeCurrentUid();

                      if (messages.isNotEmpty) {
                        final newest = messages.first;
                        final newestSenderId =
                            newest.data()['senderId']?.toString() ?? '';
                        if (newestSenderId.isNotEmpty &&
                            newestSenderId != currentUid &&
                            _lastMarkedIncomingMessageId != newest.id) {
                          _lastMarkedIncomingMessageId = newest.id;
                          unawaited(_markChatAsReadSafely(chatRoomId!));
                        }
                      }

                      final profileIntro = _ChatProfileIntro(
                        displayName: chatTitle,
                        subtitle: _headerSubtitle,
                        logoUrl: logoUrl,
                        isVerified: isCustomer && _provider?.isApproved == true,
                        isEmpty: messages.isEmpty,
                        onViewProfile: canOpenProfile
                            ? _openProviderProfile
                            : null,
                      );

                      if (messages.isEmpty) {
                        return ListView(
                          padding: const EdgeInsets.fromLTRB(20, 28, 20, 24),
                          children: [
                            profileIntro,
                            const SizedBox(height: 20),
                            const Center(
                              child: Text(
                                'No messages yet. Start the conversation.',
                                textAlign: TextAlign.center,
                                style: TextStyle(
                                  fontSize: 13.5,
                                  color: AppColors.secondaryTextAccessible,
                                ),
                              ),
                            ),
                          ],
                        );
                      }

                      return ListView.builder(
                        reverse: true,
                        keyboardDismissBehavior:
                            ScrollViewKeyboardDismissBehavior.onDrag,
                        padding: const EdgeInsets.fromLTRB(14, 16, 14, 16),
                        itemCount: messages.length + 1,
                        itemBuilder: (context, index) {
                          if (index == messages.length) {
                            return Padding(
                              padding: const EdgeInsets.only(
                                top: 12,
                                bottom: 20,
                              ),
                              child: profileIntro,
                            );
                          }

                          final data = messages[index].data();
                          final senderId = data['senderId']?.toString() ?? '';
                          final senderRole =
                              data['senderRole']?.toString() ?? '';
                          final message = data['message']?.toString() ?? '';
                          final createdAt = data['createdAt'];
                          final createdDate = _toDateTime(createdAt);

                          // Note: messages are newest-first (reverse: true).
                          // `older` is at index + 1 (visually above).
                          // `newer` is at index - 1 (visually below).
                          final olderData = index + 1 < messages.length
                              ? messages[index + 1].data()
                              : null;
                          final newerData = index - 1 >= 0
                              ? messages[index - 1].data()
                              : null;

                          final olderDate = olderData != null
                              ? _toDateTime(olderData['createdAt'])
                              : null;
                          final newerDate = newerData != null
                              ? _toDateTime(newerData['createdAt'])
                              : null;

                          final showDateSeparator =
                              createdDate != null &&
                              (olderDate == null ||
                                  !_isSameDay(createdDate, olderDate));

                          final sameAsNewer =
                              newerData != null &&
                              (newerData['senderId']?.toString() ?? '') ==
                                  senderId &&
                              (createdDate == null ||
                                  newerDate == null ||
                                  _isSameDay(createdDate, newerDate));

                          final sameAsOlder =
                              olderData != null &&
                              (olderData['senderId']?.toString() ?? '') ==
                                  senderId &&
                              !showDateSeparator;

                          final isMine = senderId == currentUid;

                          return Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              if (showDateSeparator)
                                _DateSeparatorPill(
                                  label: _formatDayLabel(createdDate),
                                ),
                              ChatBubble(
                                message: message,
                                senderRole: senderRole,
                                isMine: isMine,
                                createdAt: createdAt,
                                avatarUrl: isMine ? null : logoUrl,
                                senderName: chatTitle,
                                showAvatar: !isMine && !sameAsNewer,
                                reserveAvatarSpace: !isMine,
                                groupedWithAbove: sameAsOlder,
                                groupedWithBelow: sameAsNewer,
                              ),
                            ],
                          );
                        },
                      );
                    },
                  ),
                ),
                _ChatComposer(
                  controller: messageController,
                  hintText: 'Message $chatTitle...',
                  isSending: isSending,
                  onSend: _sendMessage,
                ),
              ],
            ),
    );
  }
}

class _ChatProfileIntro extends StatelessWidget {
  const _ChatProfileIntro({
    required this.displayName,
    required this.subtitle,
    required this.logoUrl,
    required this.isVerified,
    required this.isEmpty,
    this.onViewProfile,
  });

  final String displayName;
  final String subtitle;
  final String? logoUrl;
  final bool isVerified;
  final bool isEmpty;
  final VoidCallback? onViewProfile;

  @override
  Widget build(BuildContext context) {
    return Container(
      key: const ValueKey('chat-provider-profile-intro'),
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 18),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(AppRadius.card),
        border: Border.all(color: AppColors.border),
        boxShadow: AppShadows.card,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          _ChatAvatar(
            imageUrl: logoUrl,
            displayName: displayName,
            size: 72,
            borderWidth: 2,
          ),
          const SizedBox(height: 12),
          Row(
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Flexible(
                child: Text(
                  displayName,
                  textAlign: TextAlign.center,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: AppTypography.cardTitle.copyWith(
                    fontSize: 18,
                    fontWeight: FontWeight.w800,
                    color: AppColors.mainText,
                  ),
                ),
              ),
              if (isVerified) ...[
                const SizedBox(width: 5),
                const Icon(
                  Icons.verified_rounded,
                  size: 18,
                  color: AppColors.primaryStrong,
                ),
              ],
            ],
          ),
          const SizedBox(height: 4),
          Text(
            subtitle,
            textAlign: TextAlign.center,
            style: AppTypography.bodySmall.copyWith(
              fontSize: 13,
              color: AppColors.secondaryTextAccessible,
              fontWeight: FontWeight.w500,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            isEmpty
                ? 'Coordinate your menu, schedule, and event details here.'
                : 'Booking conversation on FEASTA',
            textAlign: TextAlign.center,
            style: AppTypography.caption.copyWith(
              fontSize: 12,
              color: AppColors.secondaryTextAccessible,
            ),
          ),
          if (onViewProfile != null) ...[
            const SizedBox(height: 12),
            OutlinedButton.icon(
              onPressed: onViewProfile,
              style: OutlinedButton.styleFrom(
                backgroundColor: AppColors.primarySubtle,
                foregroundColor: AppColors.primaryStrong,
                side: BorderSide(
                  color: AppColors.primary.withValues(alpha: 0.2),
                ),
                minimumSize: const Size(0, 38),
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 8,
                ),
                shape: const StadiumBorder(),
                textStyle: AppTypography.label.copyWith(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                ),
              ),
              icon: const Icon(Icons.storefront_outlined, size: 16),
              label: const Text('View profile'),
            ),
          ],
        ],
      ),
    );
  }
}

class _ChatAvatar extends StatelessWidget {
  const _ChatAvatar({
    required this.imageUrl,
    required this.displayName,
    required this.size,
    this.borderWidth = 1,
  });

  final String? imageUrl;
  final String displayName;
  final double size;
  final double borderWidth;

  @override
  Widget build(BuildContext context) {
    final hasImage = imageUrl != null && imageUrl!.trim().isNotEmpty;

    return Container(
      width: size,
      height: size,
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: hasImage ? AppColors.surface : AppColors.primarySubtle,
        shape: BoxShape.circle,
        border: Border.all(color: AppColors.border, width: borderWidth),
      ),
      child: hasImage
          ? Image.network(
              imageUrl!.trim(),
              fit: BoxFit.cover,
              errorBuilder: (_, _, _) =>
                  _AvatarFallback(name: displayName, size: size),
            )
          : _AvatarFallback(name: displayName, size: size),
    );
  }
}

class _AvatarFallback extends StatelessWidget {
  const _AvatarFallback({required this.name, required this.size});

  final String name;
  final double size;

  String get _initials {
    final parts = name
        .trim()
        .split(RegExp(r'\s+'))
        .where((p) => p.isNotEmpty)
        .toList();
    if (parts.isEmpty) return '';
    if (parts.length == 1) return parts.first.substring(0, 1).toUpperCase();
    return '${parts[0][0]}${parts[1][0]}'.toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final initials = _initials;
    if (initials.isEmpty) {
      return Center(
        child: Icon(
          Icons.storefront_outlined,
          color: AppColors.primaryStrong,
          size: size * 0.48,
        ),
      );
    }
    return Center(
      child: Text(
        initials,
        style: TextStyle(
          color: AppColors.primaryStrong,
          fontWeight: FontWeight.w800,
          fontSize: size * 0.36,
        ),
      ),
    );
  }
}

class _DateSeparatorPill extends StatelessWidget {
  const _DateSeparatorPill({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Center(
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          decoration: BoxDecoration(
            color: AppColors.surfaceMuted,
            borderRadius: BorderRadius.circular(AppRadius.pill),
          ),
          child: Text(
            label,
            style: AppTypography.caption.copyWith(
              fontSize: 11.5,
              fontWeight: FontWeight.w600,
              color: AppColors.secondaryTextAccessible,
            ),
          ),
        ),
      ),
    );
  }
}

class _ChatComposer extends StatelessWidget {
  const _ChatComposer({
    required this.controller,
    required this.hintText,
    required this.isSending,
    required this.onSend,
  });

  final TextEditingController controller;
  final String hintText;
  final bool isSending;
  final VoidCallback onSend;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
      decoration: const BoxDecoration(
        color: AppColors.surface,
        border: Border(top: BorderSide(color: AppColors.border)),
      ),
      child: SafeArea(
        top: false,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Expanded(
              child: TextField(
                controller: controller,
                maxLength: 4000,
                minLines: 1,
                maxLines: 4,
                textCapitalization: TextCapitalization.sentences,
                textInputAction: TextInputAction.newline,
                style: AppTypography.bodySmall.copyWith(
                  fontSize: 14.5,
                  color: AppColors.mainText,
                ),
                decoration: InputDecoration(
                  counterText: '',
                  hintText: hintText,
                  hintStyle: AppTypography.bodySmall.copyWith(
                    fontSize: 14,
                    color: AppColors.secondaryTextAccessible,
                  ),
                  filled: true,
                  fillColor: AppColors.background,
                  isDense: true,
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 11,
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(22),
                    borderSide: const BorderSide(color: AppColors.border),
                  ),
                  focusedBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(22),
                    borderSide: const BorderSide(
                      color: AppColors.primary,
                      width: 1.4,
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 8),
            ValueListenableBuilder<TextEditingValue>(
              valueListenable: controller,
              builder: (context, value, _) {
                final canSend = !isSending && value.text.trim().isNotEmpty;
                return SizedBox(
                  width: 44,
                  height: 44,
                  child: Material(
                    color: canSend || isSending
                        ? AppColors.primary
                        : AppColors.surfaceMuted,
                    shape: const CircleBorder(),
                    child: IconButton(
                      tooltip: 'Send message',
                      onPressed: canSend ? onSend : null,
                      icon: isSending
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(
                                color: Colors.white,
                                strokeWidth: 2,
                              ),
                            )
                          : Icon(
                              Icons.send_rounded,
                              size: 20,
                              color: canSend
                                  ? Colors.white
                                  : AppColors.secondaryTextAccessible,
                            ),
                    ),
                  ),
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}

class ChatBubble extends StatelessWidget {
  final String message;
  final String senderRole;
  final bool isMine;
  final dynamic createdAt;
  final String? avatarUrl;
  final String senderName;
  final bool showAvatar;
  final bool reserveAvatarSpace;
  final bool groupedWithAbove;
  final bool groupedWithBelow;

  const ChatBubble({
    super.key,
    required this.message,
    required this.senderRole,
    required this.isMine,
    required this.createdAt,
    this.avatarUrl,
    this.senderName = '',
    this.showAvatar = false,
    this.reserveAvatarSpace = false,
    this.groupedWithAbove = false,
    this.groupedWithBelow = false,
  });

  String get timeText {
    final date = _toDateTime(createdAt);
    if (date == null) return '';
    final hour = date.hour % 12 == 0 ? 12 : date.hour % 12;
    final minute = date.minute.toString().padLeft(2, '0');
    final period = date.hour >= 12 ? 'PM' : 'AM';
    return '$hour:$minute $period';
  }

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.only(
      topLeft: Radius.circular(!isMine && groupedWithAbove ? 6 : 18),
      topRight: Radius.circular(isMine && groupedWithAbove ? 6 : 18),
      bottomLeft: Radius.circular(!isMine ? (groupedWithBelow ? 6 : 4) : 18),
      bottomRight: Radius.circular(isMine ? (groupedWithBelow ? 6 : 4) : 18),
    );

    final bubble = ConstrainedBox(
      constraints: BoxConstraints(
        maxWidth: MediaQuery.sizeOf(context).width * 0.72,
      ),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: isMine ? AppColors.primary : AppColors.surface,
          borderRadius: radius,
          border: isMine ? null : Border.all(color: AppColors.border),
          boxShadow: isMine ? null : AppShadows.card,
        ),
        child: Column(
          crossAxisAlignment: isMine
              ? CrossAxisAlignment.end
              : CrossAxisAlignment.start,
          children: [
            Text(
              message,
              style: TextStyle(
                color: isMine ? Colors.white : AppColors.mainText,
                fontSize: 14.5,
                height: 1.4,
              ),
            ),
            if (timeText.isNotEmpty && !groupedWithBelow) ...[
              const SizedBox(height: 4),
              Text(
                timeText,
                style: TextStyle(
                  color: isMine
                      ? Colors.white.withValues(alpha: 0.74)
                      : AppColors.secondaryTextAccessible,
                  fontSize: 10.5,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ],
          ],
        ),
      ),
    );

    return Padding(
      padding: EdgeInsets.only(bottom: groupedWithBelow ? 3 : AppSpacing.sm),
      child: Row(
        mainAxisAlignment: isMine
            ? MainAxisAlignment.end
            : MainAxisAlignment.start,
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          if (!isMine && reserveAvatarSpace) ...[
            if (showAvatar)
              _ChatAvatar(
                imageUrl: avatarUrl,
                displayName: senderName,
                size: 28,
              )
            else
              const SizedBox(width: 28),
            const SizedBox(width: 8),
          ],
          Flexible(child: bubble),
        ],
      ),
    );
  }
}

DateTime? _toDateTime(dynamic value) {
  if (value is Timestamp) return value.toDate();
  if (value is DateTime) return value;
  return null;
}

bool _isSameDay(DateTime a, DateTime b) =>
    a.year == b.year && a.month == b.month && a.day == b.day;

String _formatDayLabel(DateTime date) {
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  final target = DateTime(date.year, date.month, date.day);
  final difference = today.difference(target).inDays;

  if (difference == 0) return 'Today';
  if (difference == 1) return 'Yesterday';

  const months = <String>[
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  final month = months[date.month - 1];
  if (date.year == now.year) {
    return '$month ${date.day}';
  }
  return '$month ${date.day}, ${date.year}';
}
