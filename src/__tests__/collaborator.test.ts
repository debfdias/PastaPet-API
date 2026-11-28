import request from "supertest";
import { app } from "../server";
import { prisma } from "./setup";
import jwt from "jsonwebtoken";
import { PetType, PetGender } from "../generated/prisma/client";
import bcrypt from "bcryptjs";

function tokenFor(user: { id: string; email: string }) {
  return jwt.sign(
    { userId: user.id, email: user.email },
    process.env.JWT_SECRET || "test-secret",
    { expiresIn: "1h" }
  );
}

describe("Shared access (collaborators)", () => {
  let petId: string;
  let ownerId = "";
  let strangerId = "";
  let strangerEmail = "";
  let ownerToken = "";
  let memberToken = "";
  let strangerToken = "";

  beforeEach(async () => {
    const password = await bcrypt.hash("password123", 10);
    const owner = await prisma.user.create({
      data: { email: "owner@example.com", password, fullName: "Owner" },
    });
    const member = await prisma.user.create({
      data: { email: "member@example.com", password, fullName: "Member" },
    });
    const stranger = await prisma.user.create({
      data: { email: "stranger@example.com", password, fullName: "Stranger" },
    });
    ownerId = owner.id;
    strangerId = stranger.id;
    strangerEmail = stranger.email;

    const pet = await prisma.pet.create({
      data: {
        name: "Rex",
        type: PetType.DOG,
        breed: "Lab",
        dob: new Date("2020-01-01"),
        weight: 10,
        gender: PetGender.MALE,
        userId: owner.id,
      },
    });
    petId = pet.id;

    // Accepted collaboration: `member` may act on `owner`'s pets.
    await prisma.collaborator.create({
      data: {
        ownerId: owner.id,
        invitedEmail: member.email,
        memberId: member.id,
        status: "ACCEPTED",
        acceptedAt: new Date(),
      },
    });

    ownerToken = tokenFor(owner);
    memberToken = tokenFor(member);
    strangerToken = tokenFor(stranger);
  });

  it("owner sees their own pet", async () => {
    const res = await request(app)
      .get(`/api/pets/${petId}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("name", "Rex");
  });

  it("accepted collaborator can access the owner's pet", async () => {
    const res = await request(app)
      .get(`/api/pets/${petId}`)
      .set("Authorization", `Bearer ${memberToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("name", "Rex");
  });

  it("collaborator's pet list includes the owner's pet", async () => {
    const res = await request(app)
      .get(`/api/pets`)
      .set("Authorization", `Bearer ${memberToken}`);
    expect(res.status).toBe(200);
    expect(res.body.some((p: { id: string }) => p.id === petId)).toBe(true);
  });

  it("collaborator can edit the owner's pet", async () => {
    const res = await request(app)
      .put(`/api/pets/${petId}`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ name: "Rex II" });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("name", "Rex II");
  });

  it("a stranger cannot access the owner's pet", async () => {
    const res = await request(app)
      .get(`/api/pets/${petId}`)
      .set("Authorization", `Bearer ${strangerToken}`);
    expect(res.status).toBe(404);
  });

  it("a stranger's pet list does not include the owner's pet", async () => {
    const res = await request(app)
      .get(`/api/pets`)
      .set("Authorization", `Bearer ${strangerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.some((p: { id: string }) => p.id === petId)).toBe(false);
  });

  it("a PENDING (not accepted) invite does NOT grant access", async () => {
    await prisma.collaborator.create({
      data: {
        ownerId,
        invitedEmail: strangerEmail,
        memberId: strangerId,
        status: "PENDING",
      },
    });
    const res = await request(app)
      .get(`/api/pets/${petId}`)
      .set("Authorization", `Bearer ${strangerToken}`);
    expect(res.status).toBe(404);
  });

  it("owner can invite by email (creates a PENDING invitation)", async () => {
    const res = await request(app)
      .post("/api/collaborators")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ email: strangerEmail });
    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty("status", "PENDING");
  });

  it("owner cannot invite themselves", async () => {
    const res = await request(app)
      .post("/api/collaborators")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ email: "owner@example.com" });
    expect(res.status).toBe(400);
  });

  it("invitee sees, accepts, and then gains access", async () => {
    const invite = await request(app)
      .post("/api/collaborators")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ email: strangerEmail });
    const invitationId = invite.body.id;

    const list = await request(app)
      .get("/api/collaborators/invitations")
      .set("Authorization", `Bearer ${strangerToken}`);
    expect(
      list.body.invitations.some((i: { id: string }) => i.id === invitationId)
    ).toBe(true);

    const accept = await request(app)
      .post(`/api/collaborators/${invitationId}/accept`)
      .set("Authorization", `Bearer ${strangerToken}`);
    expect(accept.status).toBe(200);
    expect(accept.body).toHaveProperty("status", "ACCEPTED");

    // Access is granted only after accepting.
    const pet = await request(app)
      .get(`/api/pets/${petId}`)
      .set("Authorization", `Bearer ${strangerToken}`);
    expect(pet.status).toBe(200);
  });
});
