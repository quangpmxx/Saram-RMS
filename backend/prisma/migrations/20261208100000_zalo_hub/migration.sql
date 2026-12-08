-- Zalo Hub (2026-12-08, user duyệt): tài khoản Zalo cá nhân của công ty, người chăm sóc chung,
-- người chat, hội thoại 1-1, tin nhắn. Chỉ tạo bảng mới, không đổi bảng cũ.

-- CreateTable
CREATE TABLE "zalo_accounts" (
    "id" UUID NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "zalo_uid" VARCHAR(64),
    "zalo_name" VARCHAR(255),
    "zalo_phone" VARCHAR(20),
    "friend_count" INTEGER,
    "avatar_url" VARCHAR(1000),
    "owner_id" UUID NOT NULL,
    "encrypted_session" TEXT,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending_qr',
    "last_error" VARCHAR(500),
    "qr_image" TEXT,
    "qr_updated_at" TIMESTAMP(3),
    "connected_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "zalo_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "zalo_account_members" (
    "id" UUID NOT NULL,
    "zalo_account_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "zalo_account_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "zalo_contacts" (
    "id" UUID NOT NULL,
    "zalo_account_id" UUID NOT NULL,
    "zalo_uid" VARCHAR(64) NOT NULL,
    "display_name" VARCHAR(255) NOT NULL,
    "avatar_url" VARCHAR(1000),
    "phone" VARCHAR(20),
    "lead_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "zalo_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "zalo_conversations" (
    "id" UUID NOT NULL,
    "zalo_account_id" UUID NOT NULL,
    "contact_id" UUID NOT NULL,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "important" BOOLEAN NOT NULL DEFAULT false,
    "unread_count" INTEGER NOT NULL DEFAULT 0,
    "last_message_at" TIMESTAMP(3),
    "last_message_text" VARCHAR(500),
    "last_inbound_at" TIMESTAMP(3),
    "last_outbound_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "zalo_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "zalo_messages" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "zalo_msg_id" VARCHAR(64),
    "direction" VARCHAR(3) NOT NULL,
    "kind" VARCHAR(20) NOT NULL DEFAULT 'text',
    "text" TEXT,
    "attachment" JSONB,
    "status" VARCHAR(12) NOT NULL DEFAULT 'sent',
    "error" VARCHAR(500),
    "sent_by" UUID,
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "zalo_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "zalo_accounts_zalo_uid_key" ON "zalo_accounts"("zalo_uid");

-- CreateIndex
CREATE UNIQUE INDEX "zalo_account_members_zalo_account_id_account_id_key" ON "zalo_account_members"("zalo_account_id", "account_id");

-- CreateIndex
CREATE INDEX "zalo_contacts_phone_idx" ON "zalo_contacts"("phone");

-- CreateIndex
CREATE INDEX "zalo_contacts_lead_id_idx" ON "zalo_contacts"("lead_id");

-- CreateIndex
CREATE UNIQUE INDEX "zalo_contacts_zalo_account_id_zalo_uid_key" ON "zalo_contacts"("zalo_account_id", "zalo_uid");

-- CreateIndex
CREATE UNIQUE INDEX "zalo_conversations_contact_id_key" ON "zalo_conversations"("contact_id");

-- CreateIndex
CREATE INDEX "zalo_conversations_zalo_account_id_last_message_at_idx" ON "zalo_conversations"("zalo_account_id", "last_message_at");

-- CreateIndex
CREATE INDEX "zalo_messages_conversation_id_sent_at_idx" ON "zalo_messages"("conversation_id", "sent_at");

-- CreateIndex
CREATE INDEX "zalo_messages_sent_at_idx" ON "zalo_messages"("sent_at");

-- CreateIndex
CREATE UNIQUE INDEX "zalo_messages_conversation_id_zalo_msg_id_key" ON "zalo_messages"("conversation_id", "zalo_msg_id");

-- AddForeignKey
ALTER TABLE "zalo_accounts" ADD CONSTRAINT "zalo_accounts_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zalo_account_members" ADD CONSTRAINT "zalo_account_members_zalo_account_id_fkey" FOREIGN KEY ("zalo_account_id") REFERENCES "zalo_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zalo_account_members" ADD CONSTRAINT "zalo_account_members_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zalo_contacts" ADD CONSTRAINT "zalo_contacts_zalo_account_id_fkey" FOREIGN KEY ("zalo_account_id") REFERENCES "zalo_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zalo_contacts" ADD CONSTRAINT "zalo_contacts_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zalo_conversations" ADD CONSTRAINT "zalo_conversations_zalo_account_id_fkey" FOREIGN KEY ("zalo_account_id") REFERENCES "zalo_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zalo_conversations" ADD CONSTRAINT "zalo_conversations_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "zalo_contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zalo_messages" ADD CONSTRAINT "zalo_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "zalo_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zalo_messages" ADD CONSTRAINT "zalo_messages_sent_by_fkey" FOREIGN KEY ("sent_by") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

